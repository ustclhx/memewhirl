import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { isBillingMockEnabled } from '../../packages/config/src/billing-mock.ts'
import { isMain } from '../lib/is-main.mjs'

import { parseJsonc, workerBuildTarget } from '../production/check-wrangler-envs.mjs'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const paymentSecrets = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'PAYPAL_CLIENT_ID',
  'PAYPAL_CLIENT_SECRET',
  'PAYPAL_WEBHOOK_ID',
]
const optionalSecrets = ['RESEND_API_KEY', 'AI_GATEWAY_TOKEN', 'SENTRY_DSN']
const webOnlyOptionalSecrets = ['INDEXNOW_KEY']
// 缺少时仅文件签名入口返回 503，不阻断认证、营销页和不需要 S3 的清理 Cron。
const storageSecrets = ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']

export const secretRequirements = {
  web: {
    required: [
      'BETTER_AUTH_SECRET',
      'TURNSTILE_SECRET_KEY',
      'MEME_PROMPTS',
      'MODERATION_PROMPT',
      'MODERATION_CONFIG',
      // 只开谷歌登录（template.config.ts auth.oauth）；预发谷歌登录待配期间由 AUTH_OAUTH_PENDING 标为未开通
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      ...paymentSecrets,
    ],
    optional: [...optionalSecrets, ...storageSecrets, ...webOnlyOptionalSecrets],
  },
  jobs: { required: paymentSecrets, optional: optionalSecrets },
}

function readStagingTarget(worker) {
  const file = new URL(`../../apps/${worker}/wrangler.jsonc`, import.meta.url)
  return parseJsonc(readFileSync(file, 'utf8')).env.staging
}

async function listSecrets(worker) {
  const { stdout } = await execFileAsync(
    'pnpm',
    [
      '--filter',
      `@memewhirl/${worker}`,
      'exec',
      'wrangler',
      'secret',
      'list',
      '--env',
      'staging',
      '--format',
      'json',
    ],
    {
      cwd: repoRoot,
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
      timeout: 60_000,
    },
  )
  return JSON.parse(stdout)
}

export async function checkSecrets({
  list = listSecrets,
  readTarget = readStagingTarget,
  write = console.log,
  error = console.error,
} = {}) {
  let exitCode = 0
  for (const [worker, requirements] of Object.entries(secretRequirements)) {
    let names
    try {
      const secrets = await list(worker)
      if (!Array.isArray(secrets) || secrets.some((secret) => typeof secret?.name !== 'string')) {
        throw new Error('Invalid secret list')
      }
      names = new Set(secrets.map((secret) => secret.name))
    } catch {
      // Wrangler 的错误可能携带认证或网络信息，只报告固定的失败提示。
      error(`${worker}: secret list failed`)
      exitCode = 1
      continue
    }
    const target = readTarget(worker)
    const simulated = isBillingMockEnabled(
      target.vars ?? {},
      workerBuildTarget(worker, 'staging', target),
    )
    for (const category of ['required', 'optional']) {
      for (const name of requirements[category]) {
        if (names.has(name) || (simulated && paymentSecrets.includes(name))) continue
        write(`${worker} ${category}: ${name}`)
        if (category === 'required') exitCode = 1
      }
    }
  }
  return exitCode
}

if (isMain(import.meta.url)) {
  process.exitCode = await checkSecrets()
}
