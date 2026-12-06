import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMain } from '../lib/is-main.mjs'
import {
  checkMemeGeneration,
  checkProductionPaymentVars,
  workerBuildTarget,
} from './check-wrangler-envs.mjs'
import { jobSummary } from './release-policy.mjs'

/** 生产支付与监控标签：任何 secret 或绑定都不得同名覆盖（runbook §8.B）。 */
export const PAYMENT_SETTINGS = new Set(['BILLING_MOCK', 'PAYMENT_MODE', 'SENTRY_ENVIRONMENT'])
/** 环境变量名格式；不符合的键名本身可能夹带值或日志指令，诊断里只报数量不报原文。 */
export const SECRET_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

// 绑定名所在字段：数组字段取各项的名称键，单项字段取 binding。
const BINDING_LISTS = {
  r2_buckets: 'binding',
  kv_namespaces: 'binding',
  d1_databases: 'binding',
  hyperdrive: 'binding',
  workflows: 'binding',
  ratelimits: 'name',
  services: 'binding',
  analytics_engine_datasets: 'binding',
  vectorize: 'binding',
  secrets_store_secrets: 'binding',
  send_email: 'name',
  dispatch_namespaces: 'binding',
  mtls_certificates: 'binding',
  pipelines: 'binding',
}
const SINGLE_BINDINGS = ['ai', 'assets', 'browser', 'images', 'version_metadata']

/** 部署配置某一环境里会成为 Worker 绑定的全部名称：vars 键与各类资源绑定名。 */
export function deploymentBindingNames(target = {}) {
  const names = new Set(Object.keys(target.vars ?? {}))
  for (const [field, key] of Object.entries(BINDING_LISTS))
    for (const item of target[field] ?? []) if (item?.[key]) names.add(item[key])
  for (const field of SINGLE_BINDINGS) if (target[field]?.binding) names.add(target[field].binding)
  for (const item of target.queues?.producers ?? []) if (item?.binding) names.add(item.binding)
  for (const item of target.durable_objects?.bindings ?? []) if (item?.name) names.add(item.name)
  for (const item of target.unsafe?.bindings ?? []) if (item?.name) names.add(item.name)
  return names
}

/**
 * 首发随部署上传的 secret 不得使用的名称：支付与监控标签、发布时 --var 注入的 APP_VERSION，
 * 以及该环境已声明的 vars 与绑定。Wrangler 会把 --secrets-file 的条目作为同名绑定上传，同名即覆盖发布配置。
 */
export function reservedSecretNames(target) {
  return new Set([...PAYMENT_SETTINGS, 'APP_VERSION', ...deploymentBindingNames(target)])
}

/** 正式阶段（未设置或 live）两端运行时必须有 SENTRY_DSN；testing 只告警。其余取值按正式处理。 */
export function runtimeSentryRequired(phase) {
  return (phase || 'live') !== 'testing'
}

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

/** 读取首发准备步骤写出的本地 secret 文件，只取键名；任何错误都不带文件内容。 */
function readFirstReleaseNames(app, path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape')
    const names = Object.keys(parsed)
    if (names.some((name) => !SECRET_NAME_PATTERN.test(name))) throw new Error('names')
    return names
  } catch {
    throw new Error(`${app}: cannot read the first-release secret file prepared for this release`)
  }
}

/**
 * 读取发布步骤实际使用的两个配置。Web 构建产物已展开为顶层，Jobs 仍通过 --env production 选段。
 * 首发（两个 Worker 都不存在）时 secret 名称取自本次已校验的首发文件，不去查询不存在的 Worker；
 * 已有 Worker 时查询远端名称。
 */
export function checkReleasePayments(
  root,
  {
    list = listSecretNames,
    firstRelease = false,
    secretFiles = {},
    phase,
    warn = (line) => console.log(line),
    summary = jobSummary,
  } = {},
) {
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

    let names
    if (firstRelease) {
      if (!secretFiles[app])
        throw new Error(`${app}: first release requires the prepared first-release secret file`)
      names = readFirstReleaseNames(app, secretFiles[app])
      // 首发文件里的每个键都会成为绑定：与最终配置的 vars / 绑定同名即覆盖发布配置。
      const reserved = reservedSecretNames(target)
      const clashes = names.filter((name) => reserved.has(name))
      if (clashes.length)
        throw new Error(
          `${app}: first-release secrets must not override deployment settings: ${clashes.join(', ')}`,
        )
    } else {
      // Wrangler 保留已存在的 secret。只查名称，阻止 secret 或其他绑定覆盖生产支付配置。
      try {
        names = list(cwd, args)
        if (!Array.isArray(names) || names.some((name) => typeof name !== 'string'))
          throw new Error('Invalid list')
      } catch {
        throw new Error(`${app}: cannot verify production Worker secret names`)
      }
    }
    for (const name of [
      ...names,
      ...(target.unsafe?.bindings ?? []).map((binding) => binding.name),
      ...(target.secrets_store_secrets ?? []).map((secret) => secret.binding),
    ])
      if (PAYMENT_SETTINGS.has(name))
        throw new Error(`${app}: production must not override ${name} through a binding`)

    // 两个 Worker 的监控入口缺 SENTRY_DSN 即停用监控；正式阶段在迁移前拦住。
    if (!names.includes('SENTRY_DSN')) {
      if (runtimeSentryRequired(phase))
        throw new Error(`${app}: production runtime requires the SENTRY_DSN secret`)
      const message = `${app}: production runtime has no SENTRY_DSN secret (RELEASE_PHASE=testing)`
      warn(`::warning::${message}`)
      summary(`Sentry warning: ${message}`)
    }
  }
}

/**
 * 真实生成开关：读取本次发布实际使用的两个配置（web 构建产物、jobs 发布配置的生产段），
 * 生产只接受 open 或 closed 且两端一致；不符合时在迁移前失败。
 */
export function checkReleaseMemeGeneration(root) {
  const read = (app, path) => {
    try {
      return JSON.parse(readFileSync(join(root, 'apps', app, path), 'utf8'))
    } catch {
      throw new Error(`${app}: cannot read the production deployment configuration at ${path}`)
    }
  }
  const web = read('web', 'dist/server/wrangler.json')
  const jobs = read('jobs', 'wrangler.deploy.json')
  const problems = checkMemeGeneration('production', web.vars, jobs.env?.production)
  if (problems.length) throw new Error(problems.join('\n'))
}

if (isMain(import.meta.url)) {
  try {
    checkReleaseMemeGeneration(process.cwd())
    checkReleasePayments(process.cwd(), {
      firstRelease: process.env.FIRST_RELEASE === 'true',
      secretFiles: { web: process.env.WEB_SECRETS_FILE, jobs: process.env.JOBS_SECRETS_FILE },
      phase: process.env.RELEASE_PHASE,
    })
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
