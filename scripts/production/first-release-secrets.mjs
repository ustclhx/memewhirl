import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMain } from '../lib/is-main.mjs'
import {
  reservedSecretNames,
  runtimeSentryRequired,
  SECRET_NAME_PATTERN,
} from './check-release-payments.mjs'
import { parseJsonc } from './check-wrangler-envs.mjs'
import { jobSummary } from './release-policy.mjs'

// 首发时随首次部署上传的 Worker 密钥（deploy-production.yml「Prepare first-release Worker secrets」）。
// 输入来自 production environment 的两份 JSON secret。任何输出都不得带输入原文或片段：
// 解析失败只报「格式不对」和已校验格式的键名；解析成功后逐值注册日志掩码，再写 600 权限的临时文件。

/**
 * 两个 Worker 运行时实际读取、按本项目开关必须有的密钥（预发清单 scripts/staging/check-secrets.mjs 同源）：
 * - web：认证签名、人机验证、谷歌登录（packages/auth/src/env.ts）；梗提示词（features/memes/generate.server.ts）；
 *   图片审核提示词与策略（features/files/runtime.ts，缺一项时上传全部被拦）；上传与下载签名（storage presign）；
 *   媒体异步任务回调签名（plugins/media/src/web/media-tasks.ts）。
 * - jobs：给模型输入签名下载（plugins/media/src/jobs/workflow.ts → storage presign）与媒体回调签名；
 *   jobs 不读 BETTER_AUTH_SECRET，不强制。
 * 支付、模型服务商与可选项（邮件、IndexNow）在对应功能开通时用 wrangler secret put 追加；
 * SENTRY_DSN 在正式阶段由 prepareFirstReleaseSecrets 另行要求。
 */
export const FIRST_RELEASE_REQUIRED = {
  web: [
    'BETTER_AUTH_SECRET',
    'TURNSTILE_SECRET_KEY',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'MEME_PROMPTS',
    'MODERATION_PROMPT',
    'MODERATION_CONFIG',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'MEDIA_WEBHOOK_SECRET',
  ],
  jobs: ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'MEDIA_WEBHOOK_SECRET'],
}

/**
 * 由该 Worker 生产配置决定的额外必需项：vars 里 EMAIL_TRANSPORT=resend 时必须有 RESEND_API_KEY，
 * 否则注册验证和验证码邮件发不出（packages/config/src/email-env.ts）。
 */
export function configRequired(target) {
  return target?.vars?.EMAIL_TRANSPORT === 'resend' ? ['RESEND_API_KEY'] : []
}

const SETTING = { web: 'PRODUCTION_WEB_SECRETS_JSON', jobs: 'PRODUCTION_JOBS_SECRETS_JSON' }

/**
 * 按 GitHub runner 的命令数据规则转义：runner 解析时依次还原 %0D、%0A、%25，
 * 所以必须先转义 %，再转义回车和换行；否则值里的换行会拆开指令，续行原样出现在日志里。
 * https://github.com/actions/runner/blob/main/src/Runner.Common/ActionCommand.cs
 */
export function escapeCommandData(value) {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
}

/**
 * 一个值对应的掩码命令：整值一条，多行值再逐行各一条（去首尾空白、跳过空行）。
 * runner 本身也会把多行掩码拆行登记（ActionCommandManager.cs AddMaskCommandExtension），
 * 这里显式逐行注册，旧版 runner 或子进程逐行输出时同样被遮住。
 */
export function maskCommands(value) {
  const parts = new Set([value])
  for (const line of value.split(/[\r\n]+/)) if (line.trim()) parts.add(line.trim())
  return [...parts].map((part) => `::add-mask::${escapeCommandData(part)}`)
}

/**
 * 返回 { ok: true, values } 或 { ok: false, messages }；messages 只含配置项名称与已通过格式校验的键名，不含任何值。
 * `reserved` 为该 Worker 部署配置的保留名称，`required` 为本次必须包含的键。
 */
export function parseWorkerSecrets(worker, raw, { reserved = new Set(), required } = {}) {
  const setting = SETTING[worker]
  if (typeof raw !== 'string' || raw.trim() === '')
    return { ok: false, messages: [`${setting} is missing`] }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, messages: [`${setting} is not valid JSON`] }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return {
      ok: false,
      messages: [`${setting} must be a JSON object of secret names to string values`],
    }
  const messages = []
  // 键名先校验：不合格的键名可能夹带值或日志指令，只报数量
  const entries = Object.entries(parsed)
  const badNames = entries.filter(([name]) => !SECRET_NAME_PATTERN.test(name)).length
  if (badNames > 0)
    messages.push(`${setting} has ${badNames} key(s) that are not valid environment variable names`)
  const named = entries.filter(([name]) => SECRET_NAME_PATTERN.test(name))
  const invalid = named
    .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
    .map(([name]) => name)
  if (invalid.length > 0)
    messages.push(`${setting} has empty or non-string values for: ${invalid.join(', ')}`)
  const clashes = named.map(([name]) => name).filter((name) => reserved.has(name))
  if (clashes.length > 0)
    messages.push(
      `${setting} must not set names reserved by the deployment configuration: ${clashes.join(', ')}`,
    )
  const missing = (required ?? FIRST_RELEASE_REQUIRED[worker]).filter(
    (name) => !Object.hasOwn(parsed, name),
  )
  if (missing.length > 0)
    messages.push(`${setting} is missing required secrets: ${missing.join(', ')}`)
  return messages.length ? { ok: false, messages } : { ok: true, values: parsed }
}

/** 目标提交里该 Worker 的生产段（apps/<worker>/wrangler.jsonc 的 env.production）。 */
function readProductionTarget(root, worker) {
  const text = readFileSync(join(root, 'apps', worker, 'wrangler.jsonc'), 'utf8')
  const target = parseJsonc(text).env?.production
  if (!target) throw new Error(`${worker}: wrangler.jsonc has no env.production`)
  return target
}

export function prepareFirstReleaseSecrets(
  env,
  {
    write = (line) => process.stdout.write(`${line}\n`),
    writeFile = writeFileSync,
    root = process.cwd(),
    readTarget = (worker) => readProductionTarget(root, worker),
    summary = jobSummary,
  } = {},
) {
  const sentryRequired = runtimeSentryRequired(env.RELEASE_PHASE)
  const results = {}
  for (const worker of ['web', 'jobs']) {
    let reserved
    let target
    try {
      target = readTarget(worker)
      reserved = reservedSecretNames(target)
    } catch {
      write(`::error::${worker}: cannot read the production deployment configuration`)
      return 1
    }
    results[worker] = parseWorkerSecrets(
      worker,
      worker === 'web' ? env.WEB_SECRETS : env.JOBS_SECRETS,
      {
        reserved,
        // 正式阶段两端监控都必须随首发就位，缺了在迁移前失败；testing 只告警
        // 正式阶段两端监控都必须随首发就位；生产配置走 Resend 发信时发信密钥也必须随首发就位
        required: [
          ...FIRST_RELEASE_REQUIRED[worker],
          ...configRequired(target),
          ...(sentryRequired ? ['SENTRY_DSN'] : []),
        ],
      },
    )
  }
  const failures = Object.values(results).filter((result) => !result.ok)
  if (failures.length > 0) {
    for (const failure of failures)
      for (const message of failure.messages) write(`::error::${message}`)
    return 1
  }
  // 先注册掩码，后续步骤日志里即使出现这些值也会被遮住
  for (const { values } of Object.values(results))
    for (const value of Object.values(values)) for (const line of maskCommands(value)) write(line)
  for (const worker of ['web', 'jobs']) {
    if (!sentryRequired && !Object.hasOwn(results[worker].values, 'SENTRY_DSN')) {
      const message = `${SETTING[worker]} has no SENTRY_DSN; ${worker} runtime monitoring stays off (RELEASE_PHASE=testing)`
      write(`::warning::${message}`)
      summary(`Sentry warning: ${message}`)
    }
    const path = `${env.RUNNER_TEMP}/${worker}-secrets.json`
    writeFile(path, JSON.stringify(results[worker].values), { mode: 0o600 })
    env.GITHUB_ENV_WRITE?.(`${worker.toUpperCase()}_SECRETS_FILE=${path}`)
  }
  return 0
}

if (isMain(import.meta.url)) {
  const { appendFileSync } = await import('node:fs')
  process.exitCode = prepareFirstReleaseSecrets({
    WEB_SECRETS: process.env.WEB_SECRETS,
    JOBS_SECRETS: process.env.JOBS_SECRETS,
    RELEASE_PHASE: process.env.RELEASE_PHASE,
    RUNNER_TEMP: process.env.RUNNER_TEMP,
    GITHUB_ENV_WRITE: (line) => appendFileSync(process.env.GITHUB_ENV, `${line}\n`),
  })
}
