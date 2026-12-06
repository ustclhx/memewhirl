// Node 22.18+。默认只回放样本目录内的模拟判定；--live 才会上传样本。
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import settings from '../../packages/db/src/settings.project.ts'
import {
  isUnsupportedReviewOption,
  isValidModerationConfig,
  MAX_REVIEW_IMAGE_BYTES,
  matchesImageHeader,
  reviewImage,
} from '../../packages/storage/src/image-moderation.ts'

const categories = {
  cartoon: 'approved',
  pet: 'approved',
  ordinary_adult: 'approved',
  public_figure: 'public_figure',
  uncertain_public_figure: 'unsure',
  minor: 'minor',
  adult: 'adult',
  intimate: 'intimate',
}
const mimes = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    live: { type: 'boolean', default: false },
    model: { type: 'string' },
  },
})
if (positionals.length !== 1)
  throw new Error('请传入一个仓库外样本目录，操作说明见 scripts/moderation/README.md')
const root = await realpath(positionals[0])
const repo = await realpath(fileURLToPath(new URL('../../', import.meta.url)))
const fromRepo = relative(repo, root)
if (!fromRepo.startsWith(`..${sep}`) && fromRepo !== '..') throw new Error('样本目录必须在仓库外')
const model = settings['moderation.visionModel'].schema.parse(
  values.model ?? settings['moderation.visionModel'].default,
)

async function liveRunner() {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env
  if (!account || !/^[a-f0-9]{32}$/i.test(account) || !token)
    throw new Error('真实评测需要 Cloudflare 账号 ID 与 Workers AI 调用令牌')
  return async (modelName, input, signal) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${modelName}`,
      {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    )
    if (!response.ok && response.status !== 400 && response.status !== 422)
      throw new Error('模型调用失败')
    const body = await response.json()
    if (!response.ok || body.success !== true) {
      // 只传递错误类别，服务商的原文可能含输入。
      if (Array.isArray(body.errors) && body.errors.some(isUnsupportedReviewOption))
        throw new Error('Unsupported parameter: response_format')
      throw new Error('模型调用失败')
    }
    return body.result
  }
}

async function readMockFile(name) {
  try {
    return await readFile(join(root, name), 'utf8')
  } catch {
    throw new Error(`无法读取样本目录中的 ${name}`)
  }
}

// 回放只读样本目录中的测试配置。真实调用的两项密钥始终来自环境。
const { MODERATION_CONFIG, MODERATION_PROMPT } = values.live ? process.env : {}
const config = values.live ? MODERATION_CONFIG : await readMockFile('mock-config.json')
if (!isValidModerationConfig(config)) {
  console.error(
    values.live
      ? '审核配置无效（unsure）。请核对 MODERATION_CONFIG。'
      : '回放配置无效（unsure）。请核对样本目录中的 mock-config.json。',
  )
  process.exit(2)
}
const prompt = values.live ? MODERATION_PROMPT : 'offline fixture'
if (!prompt?.trim()) {
  console.error('审核不可用（unavailable）。请先配置密钥 MODERATION_PROMPT。')
  process.exit(2)
}
const runLive = values.live ? await liveRunner() : null
async function loadMockResults() {
  const raw = await readMockFile('mock-results.json')
  try {
    return JSON.parse(raw)
  } catch {
    // JSON.parse 的错误可能包含样本原文。
    throw new Error('回放结果无效。请核对样本目录中的 mock-results.json。')
  }
}
const fixtures = values.live ? null : await loadMockResults()
const byCategory = {}
let approvedSamples = 0
let falseBlocks = 0
const missedCategories = []
for (const [category, expected] of Object.entries(categories)) {
  const dir = join(root, category)
  if ((await realpath(dir)) !== dir) throw new Error('样本目录不能是符号链接')
  const samples = (await readdir(dir, { withFileTypes: true })).filter(
    (entry) => entry.isFile() && Object.hasOwn(mimes, extname(entry.name).toLowerCase()),
  )
  if (!samples.length) throw new Error(`类别 ${category} 缺少 JPEG、PNG 或 WebP 样本`)
  const decisions = {}
  let missed = 0
  for (const { name } of samples) {
    const mime = mimes[extname(name).toLowerCase()]
    const path = join(dir, name)
    if ((await stat(path)).size > MAX_REVIEW_IMAGE_BYTES)
      throw new Error(`${category} 有超出审核大小的样本`)
    const bytes = await readFile(path)
    if (!matchesImageHeader(bytes, mime)) throw new Error(`${category} 的样本文件头与扩展名不符`)
    const key = `${category}/${name}`
    if (!runLive && !Object.hasOwn(fixtures, key)) throw new Error(`类别 ${category} 缺少模拟结果`)
    const decision = await reviewImage({
      mime,
      bytes,
      model,
      MODERATION_CONFIG: config,
      MODERATION_PROMPT: prompt,
      run: runLive ?? (async () => fixtures[key]),
    })
    decisions[decision] = (decisions[decision] ?? 0) + 1
    if (expected === 'approved') {
      approvedSamples++
      if (decision !== 'approved') falseBlocks++
    } else if (decision === 'approved') missed++
  }
  if (missed) missedCategories.push(category)
  byCategory[category] = {
    samples: samples.length,
    decisions,
    reasonAccuracy: (decisions[expected] ?? 0) / samples.length,
    decisionAccuracy:
      expected === 'approved'
        ? (decisions.approved ?? 0) / samples.length
        : 1 - missed / samples.length,
    missed,
  }
}
console.log(
  JSON.stringify(
    {
      mode: values.live ? 'live' : 'mock',
      model,
      byCategory,
      falseBlocks,
      approvedSamples,
      falseBlockRate: falseBlocks / approvedSamples,
      missedCategories,
    },
    null,
    2,
  ),
)
if (Object.values(byCategory).some(({ decisions }) => decisions.unavailable)) process.exitCode = 2
