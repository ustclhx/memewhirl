import { describe, expect, it, vi } from 'vitest'
import { defaultPricingCatalog } from '../../../scripts/pricing-snapshot.ts'
import {
  createPricingCache,
  groupPricingPlans,
  marketingPlans,
  PRICING_RETRY_MS,
  PRICING_TTL_MS,
  pricingFeatures,
  pricingForInterval,
} from './pricing-data.ts'

describe('公开定价缓存（tasks.md 3.2）', () => {
  it('一小时内复用读取结果，到期后展示更新的价格', async () => {
    const snapshot = defaultPricingCatalog()
    let now = 1000
    let amount = 1900
    const read = vi.fn(async () => ({
      ...snapshot,
      prices: snapshot.prices.map((price) => ({ ...price, amount })),
    }))
    const cached = createPricingCache(snapshot, () => now)
    expect((await cached(read)).prices[0]?.amount).toBe(1900)
    amount = 2900
    now += PRICING_TTL_MS - 1
    expect((await cached(read)).prices[0]?.amount).toBe(1900)
    expect(read).toHaveBeenCalledTimes(1)
    now++
    expect((await cached(read)).prices[0]?.amount).toBe(2900)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('数据库不可达时：首次返回构建数据，之后沿用上次成功的数据，并在一分钟后重试', async () => {
    const snapshot = defaultPricingCatalog()
    let now = 1000
    const cached = createPricingCache(snapshot, () => now)
    const offline = vi.fn(async () => {
      throw new Error('Database unavailable')
    })
    expect(await cached(offline)).toBe(snapshot)
    await cached(offline)
    expect(offline).toHaveBeenCalledTimes(1)
    // 失败后一分钟即重试，数据库恢复后立即展示实时数据
    const live = { ...snapshot, prices: snapshot.prices.map((p) => ({ ...p, amount: 4900 })) }
    now += PRICING_RETRY_MS
    expect(await cached(async () => live)).toBe(live)
    // 刷新失败时不退回构建快照，继续展示上次成功读取的数据
    now += PRICING_TTL_MS
    expect(await cached(offline)).toBe(live)
    expect(offline).toHaveBeenCalledTimes(2)
    now += PRICING_RETRY_MS - 1
    await cached(offline)
    expect(offline).toHaveBeenCalledTimes(2)
    now++
    await cached(offline)
    expect(offline).toHaveBeenCalledTimes(3)
  })

  it('保留订阅夹具的权益与周期，并将积分包列在单独的分组', () => {
    const catalog = defaultPricingCatalog()
    const [pack] = catalog.plans
    const [price] = catalog.prices
    if (!pack || !price) throw new Error('缺少积分包测试目录')
    const sub = {
      ...pack,
      id: 'subscription-fixture',
      key: 'fixture',
      type: 'subscription' as const,
    }
    const groups = groupPricingPlans(
      marketingPlans({
        ...catalog,
        plans: [...catalog.plans, sub],
        prices: [
          ...catalog.prices,
          { ...price, planId: sub.id, interval: 'month' },
          { ...price, planId: sub.id, interval: 'year' },
        ],
      }),
    )
    const [subscription] = groups.subscriptions
    if (!subscription) throw new Error('缺少订阅夹具分组')
    expect(groups.creditPacks.map((plan) => plan.key)).toEqual(
      catalog.plans.map((plan) => plan.key),
    )
    expect(pricingForInterval(subscription, 'year').map((price) => price.interval)).toEqual([
      'year',
    ])
    expect(pricingFeatures(subscription.features)).toContainEqual({
      key: 'maxConcurrentTasks',
      value: sub.features.maxConcurrentTasks,
    })
  })

  it('仅有积分包的目录在两种订阅周期下仍返回全部一次性价格', () => {
    const catalog = defaultPricingCatalog()
    const packPlans = catalog.plans.filter((plan) => plan.type === 'credit_pack')
    const groups = groupPricingPlans(marketingPlans({ ...catalog, plans: packPlans }))
    expect(groups.subscriptions).toEqual([])
    expect(groups.creditPacks.map((plan) => plan.key)).toEqual(packPlans.map((plan) => plan.key))
    expect(groups.creditPacks.length).toBeGreaterThan(0)
    for (const pack of groups.creditPacks) {
      const prices = pricingForInterval(pack, 'month')
      expect(prices.length).toBeGreaterThan(0)
      expect(prices.every((price) => price.interval === null)).toBe(true)
      expect(pricingForInterval(pack, 'year')).toEqual(prices)
    }
  })

  it('区块展示套餐的积分、权益与价格，并合并不同支付渠道的同周期报价', () => {
    const plans = marketingPlans(defaultPricingCatalog())
    expect(
      plans.map((plan) => [
        plan.credits,
        plan.prices.map((price) => [price.interval, price.amount]),
      ]),
    ).toEqual([
      [100, [[null, 499]]],
      [300, [[null, 1299]]],
      [750, [[null, 2999]]],
    ])
    expect(plans.every((plan) => plan.storageGb === plan.features.storageGb)).toBe(true)
  })
})
