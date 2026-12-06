import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMain } from '../lib/is-main.mjs'
import { checkProductionPaymentVars, workerBuildTarget } from './check-wrangler-envs.mjs'

const paymentSettings = new Set(['BILLING_MOCK', 'PAYMENT_MODE', 'SENTRY_ENVIRONMENT'])

function listSecretNames(cwd, args) {
  const output = execFileSync(
    'pnpm',
    ['exec', 'wrangler', 'secret', 'list', ...args, '--format', 'json'],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    },
  )
  return JSON.parse(output).map((entry) => entry.name)
}

// 读取发布步骤实际使用的两个配置。Web 构建产物已展开为顶层，Jobs 仍通过 --env production 选段。
export function checkReleasePayments(root, list = listSecretNames) {
  for (const app of ['jobs', 'web']) {
    const cwd = join(root, 'apps', app)
    const path = app === 'web' ? 'dist/server/wrangler.json' : 'wrangler.deploy.json'
    const args = ['--config', path]
    let config
    try {
      config = JSON.parse(readFileSync(join(cwd, path), 'utf8'))
    } catch {
      throw new Error(`${app}: cannot read the production deployment configuration at ${path}`)
    }
    const target = app === 'web' ? config : config.env?.production
    if (app === 'jobs') args.push('--env', 'production')
    const problems = checkProductionPaymentVars(app, target?.vars)
    if (workerBuildTarget(app, config.targetEnvironment, target) !== 'production')
      problems.push(
        app === 'web'
          ? 'web: rebuild with CLOUDFLARE_ENV=production'
          : 'jobs: build with __DEPLOY_ENV__ set to "production"',
      )
    if (config.keep_vars || target?.keep_vars)
      problems.push(`${app}: disable keep_vars so production uses the checked payment settings`)
    if (problems.length) throw new Error(problems.join('\n'))

    // Wrangler 保留已存在的 secret。只查名称，阻止 secret 或其他绑定覆盖生产支付配置。
    let names
    try {
      names = list(cwd, args)
      if (!Array.isArray(names) || names.some((name) => typeof name !== 'string'))
        throw new Error('Invalid list')
    } catch {
      throw new Error(`${app}: cannot verify production Worker secret names`)
    }
    for (const name of [
      ...names,
      ...(target.unsafe?.bindings ?? []).map((binding) => binding.name),
      ...(target.secrets_store_secrets ?? []).map((secret) => secret.binding),
    ])
      if (paymentSettings.has(name))
        throw new Error(`${app}: production must not override ${name} through a binding`)
  }
}

if (isMain(import.meta.url)) {
  try {
    checkReleasePayments(process.cwd())
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
