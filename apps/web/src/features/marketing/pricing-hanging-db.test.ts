import { CREDIT_PACKS } from '@memewhirl/billing'
import type { Database } from '@memewhirl/db'
import type { KeyValueStore } from '@memewhirl/platform'
import { expect, it, vi } from 'vitest'
import { getAnnouncement } from '../admin/settings-announcement.functions.ts'
import { resolveFreeLaneRule } from '../memes/queue-copy.ts'
import { getPublicFreeLaneRule } from '../memes/queue-rule.functions.ts'
import { readMarketingPricing } from './pricing.server.ts'

vi.mock('./pricing-snapshot.ts', async () => {
  const { defaultPricingCatalog } = await import('../../../scripts/pricing-snapshot.ts')
  return { pricingSnapshot: defaultPricingCatalog() }
})
vi.mock('@tanstack/react-start', () => {
  const builder = { middleware: () => builder, handler: (handler: () => unknown) => handler }
  return { createServerFn: () => builder, createMiddleware: () => ({ client: () => ({}) }) }
})

/** 接受连接却不回应的数据库：任何查询链都能拼出来，但 await 永远等不到结果 */
function hangingDb(): Database {
  // await 读取 then 时拿到一个永不回调的函数，查询就一直挂着
  const neverSettle = () => {}
  const proxy: unknown = new Proxy(() => proxy, {
    get: (_, key) => (key === 'then' ? neverSettle : proxy),
    apply: () => proxy,
  })
  return proxy as Database
}

const empty = new Map<string, string>()
const cache: KeyValueStore = {
  get: (async (key: string) => empty.get(key) ?? null) as KeyValueStore['get'],
  put: async () => {},
  delete: async () => {},
}
const tasks: Promise<unknown>[] = []
const runtime = {
  db: hangingDb(),
  publicDb: hangingDb(),
  cache,
  config: {},
  background: { waitUntil: (task: Promise<unknown>) => void tasks.push(task) },
}
vi.mock('../../server/runtime.ts', () => ({ getWebRuntime: () => runtime }))

it('数据库挂起、共享缓存为空时，/pricing 的数据读取在时限内返回快照价格（快照态）、默认排队规则，公告按这次没读到', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const started = Date.now()
    // 与 /pricing 首屏相同：根布局读公告，定价页并行读价格目录与免费排队规则
    const [announcement, catalog, rule] = await Promise.all([
      getAnnouncement(),
      readMarketingPricing(runtime as never),
      getPublicFreeLaneRule(),
    ])
    const elapsed = Date.now() - started
    expect(elapsed).toBeLessThan(2000)
    // 公告与排队规则只等 0.5 秒，价格目录的共享缓存读取同样只等 0.5 秒
    expect(announcement).toBeNull()
    expect(catalog.snapshot).toBe(true)
    expect(rule).toBe(resolveFreeLaneRule())
    expect(catalog.plans.map((plan) => plan.key)).toEqual(CREDIT_PACKS.map((pack) => pack.key))
    expect(catalog.prices.map((price) => price.amount)).toEqual(
      CREDIT_PACKS.map((pack) => pack.prices[0]?.amount),
    )
  } finally {
    warn.mockRestore()
  }
}, 10_000)
