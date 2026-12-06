import { writeFileSync } from 'node:fs'
import { isMain } from '../lib/is-main.mjs'

// 首发时随首次部署上传的 Worker 密钥（deploy-production.yml「Prepare first-release Worker secrets」）。
// 输入来自 production environment 的两份 JSON secret。任何输出都不得带输入原文或片段：
// 解析失败只报「格式不对」和配置项名称；解析成功后逐值注册日志掩码，再写 600 权限的临时文件。

/**
 * 首发时两个 Worker 必须有的密钥。按本项目开关：认证签名、人机验证、谷歌登录；
 * 梗提示词与图片审核策略（缺一项时梗全部不可用、上传全部被拦）；上传直传与媒体回调签名。
 * 支付、模型服务商与可选项（邮件、Sentry）在对应功能开通时用 wrangler secret put 追加。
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
  jobs: ['BETTER_AUTH_SECRET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'MEDIA_WEBHOOK_SECRET'],
}

const SETTING = { web: 'PRODUCTION_WEB_SECRETS_JSON', jobs: 'PRODUCTION_JOBS_SECRETS_JSON' }

/** 返回 { ok: true, values } 或 { ok: false, message }；message 只含配置项名称与键名，不含任何值 */
export function parseWorkerSecrets(worker, raw) {
  const setting = SETTING[worker]
  if (typeof raw !== 'string' || raw.trim() === '')
    return { ok: false, message: `${setting} is missing` }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, message: `${setting} is not valid JSON` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return {
      ok: false,
      message: `${setting} must be a JSON object of secret names to string values`,
    }
  const invalid = Object.entries(parsed)
    .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
    .map(([name]) => name)
  if (invalid.length > 0)
    return {
      ok: false,
      message: `${setting} has empty or non-string values for: ${invalid.join(', ')}`,
    }
  const missing = FIRST_RELEASE_REQUIRED[worker].filter((name) => !Object.hasOwn(parsed, name))
  if (missing.length > 0)
    return { ok: false, message: `${setting} is missing required secrets: ${missing.join(', ')}` }
  return { ok: true, values: parsed }
}

export function prepareFirstReleaseSecrets(
  env,
  { write = (line) => process.stdout.write(`${line}\n`), writeFile = writeFileSync } = {},
) {
  const results = {
    web: parseWorkerSecrets('web', env.WEB_SECRETS),
    jobs: parseWorkerSecrets('jobs', env.JOBS_SECRETS),
  }
  const failures = Object.values(results).filter((result) => !result.ok)
  if (failures.length > 0) {
    for (const failure of failures) write(`::error::${failure.message}`)
    return 1
  }
  // 先注册掩码，后续步骤日志里即使出现这些值也会被遮住
  for (const { values } of Object.values(results))
    for (const value of Object.values(values)) write(`::add-mask::${value}`)
  for (const worker of ['web', 'jobs']) {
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
    RUNNER_TEMP: process.env.RUNNER_TEMP,
    GITHUB_ENV_WRITE: (line) => appendFileSync(process.env.GITHUB_ENV, `${line}\n`),
  })
}
