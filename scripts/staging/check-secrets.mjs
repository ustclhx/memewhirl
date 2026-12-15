import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { isBillingMockEnabled } from '../../packages/config/src/billing-mock.ts'
import { isMain } from '../lib/is-main.mjs'

import { parseJsonc, workerBuildTarget } from '../production/check-wrangler-envs.mjs'
import { FIRST_RELEASE_REQUIRED } from '../production/first-release-secrets.mjs'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const paymentSecrets = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'PAYPAL_CLIENT_ID',
  'PAYPAL_CLIENT_SECRET',
  'PAYPAL_WEBHOOK_ID',
]
// RESEND_API_KEY 只有 EMAIL_TRANSPORT=resend 需要；log 与 cloudflare 通道不缺它，所以只列为可选。
const optionalSecrets = ['RESEND_API_KEY', 'AI_GATEWAY_TOKEN', 'SENTRY_DSN']
const webOnlyOptionalSecrets = ['INDEXNOW_KEY']
// 谷歌登录凭据：预发以 AUTH_OAUTH_PENDING 标为待开通时运行时不要求（packages/auth/src/env.ts），这里同样放行
const googleSecrets = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']

/**
 * 预发与生产首发同一份运行时清单（scripts/production/first-release-secrets.mjs 的 FIRST_RELEASE_REQUIRED，
 * 按两端实际读取点整理），再加支付密钥；未开通的功能按真实开关放行：谷歌登录看 AUTH_OAUTH_PENDING，
 * 支付看是否实际启用测试模式模拟收款（BILLING_MOCK）。
 */
export const secretRequirements = {
  web: {
    required: [...FIRST_RELEASE_REQUIRED.web, ...paymentSecrets],
    optional: [...optionalSecrets, ...webOnlyOptionalSecrets],
  },
  jobs: {
    required: [...FIRST_RELEASE_REQUIRED.jobs, ...paymentSecrets],
    optional: optionalSecrets,
  },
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
    const oauthPending = new Set(
      (target.vars?.AUTH_OAUTH_PENDING ?? '')
        .split(',')
        .map((provider) => provider.trim())
        .filter(Boolean),
    )
    const notEnabled = (name) =>
      (simulated && paymentSecrets.includes(name)) ||
      (oauthPending.has('google') && googleSecrets.includes(name))
    for (const category of ['required', 'optional']) {
      for (const name of requirements[category]) {
        if (names.has(name) || notEnabled(name)) continue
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
