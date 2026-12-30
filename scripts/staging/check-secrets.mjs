import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { isBillingMockEnabled } from '../../packages/config/src/billing-mock.ts'
import { isMain } from '../lib/is-main.mjs'
import { parseJsonc, workerBuildTarget } from '../production/check-wrangler-envs.mjs'
import { FIRST_RELEASE_REQUIRED } from '../production/first-release-secrets.mjs'
import { stagingPresence } from '../production/staging-presence.mjs'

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
// YIR_*：yir.ai 媒体服务商，预发强制模拟、不需要，生产缺少时该服务商按未配置处理
const optionalSecrets = [
  'RESEND_API_KEY',
  'AI_GATEWAY_TOKEN',
  'SENTRY_DSN',
  'YIR_API_KEY',
  'YIR_WEBHOOK_SECRET',
]
// PVUV_INGEST_TOKEN：pvuv 爬虫上报的只写令牌，缺少时只是不上报
const webOnlyOptionalSecrets = ['INDEXNOW_KEY', 'PVUV_INGEST_TOKEN']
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

/** 所核对环境的 Wrangler 配置段（开关按该环境判断）；没有该段时视为空配置 */
function readEnvTarget(worker, environment) {
  const file = new URL(`../../apps/${worker}/wrangler.jsonc`, import.meta.url)
  return parseJsonc(readFileSync(file, 'utf8')).env?.[environment] ?? {}
}

async function listSecrets(worker, environment) {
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
      environment,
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

/**
 * 要核对的环境：显式 --env 优先；否则带预发的仓库默认 staging，不带预发的默认 production
 * （带预发与否用发布门禁同一个判断 stagingPresence）。
 */
export function resolveEnvironment(argv = [], hasStaging = () => stagingPresence()) {
  const { values } = parseArgs({ args: argv, options: { env: { type: 'string' } } })
  if (values.env !== undefined) {
    if (!/^[a-z][a-z0-9-]*$/.test(values.env)) throw new Error(`--env 无效：${values.env}`)
    return values.env
  }
  return hasStaging() ? 'staging' : 'production'
}

export async function checkSecrets({
  environment = 'staging',
  list = listSecrets,
  readTarget = readEnvTarget,
  write = console.log,
  error = console.error,
} = {}) {
  let exitCode = 0
  for (const [worker, requirements] of Object.entries(secretRequirements)) {
    let names
    try {
      const secrets = await list(worker, environment)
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
    const target = readTarget(worker, environment)
    const simulated = isBillingMockEnabled(
      target.vars ?? {},
      workerBuildTarget(worker, environment, target),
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
  const environment = resolveEnvironment(process.argv.slice(2))
  console.log(`env: ${environment}`)
  process.exitCode = await checkSecrets({ environment })
}
