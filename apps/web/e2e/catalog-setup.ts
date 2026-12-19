import { seedCatalog } from '@memewhirl/billing'
import { createDb } from '@memewhirl/db'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { PRICING_CACHE_KEY } from '../src/features/marketing/pricing-cache.server.ts'
import { deleteLocalCacheKey } from './local-cache.ts'

/**
 * 价格目录夹具（harden-derived-project-checks D2）：公开定价在首次访问时从快照或共享缓存渲染，
 * 若后台刷新早于目录写入，后续用例可能读到空目录。这里在用例开始前写入项目的积分包目录，
 * 结果与用例顺序无关；seedCatalog 按套餐 key upsert、价格按元组去重，重复运行幂等且保留后台授权的 models。
 * 写入后删除本地共享缓存里上次运行留下的目录，首次访问 /pricing 时从本轮写入的目录刷新。
 */
export default async function catalogSetup() {
  const url = readLocalEnv('DATABASE_URL')
  // 与 fixtures.ts 的 fixtureDb 相同：只写隔离的 worktree 库，不落到共享开发库。
  if (!url || !new URL(url).pathname.startsWith('/memewhirl_wt_'))
    throw new Error('E2E catalog setup requires an isolated worktree DATABASE_URL')
  const db = createDb({ connectionString: url })
  try {
    await seedCatalog(db, { enableNewPrices: true })
  } finally {
    await db.$client.end()
  }
  deleteLocalCacheKey(PRICING_CACHE_KEY)
  await warmPricingCache()
}

/**
 * 首次访问 /pricing 时缓存为空，页面先返回构建期快照，同时在后台读库；读库完成前的响应里没有积分包。
 * 分片后哪个用例先访问定价页不再固定，这里在用例开始前访问一次并等到积分包出现，
 * 之后所有用例读到的都是本轮写入的目录。服务器尚未就绪的配置（连不上）跳过，保持原有行为。
 */
async function warmPricingCache() {
  const port = readLocalEnv('WEB_PORT') ?? '3000'
  const url = `http://localhost:${port}/pricing`
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    let html: string
    try {
      html = await (await fetch(url)).text()
    } catch {
      return
    }
    if (html.includes('/app?pack=credits_100')) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('E2E catalog setup: /pricing 在 60 秒内没有出现积分包')
}
