import { describe, expect, it } from 'vitest'
import { defaultPricingCatalog } from '../../../scripts/pricing-snapshot.ts'
import {
  groupPricingPlans,
  marketingPlans,
  pricingFeatures,
  pricingForInterval,
} from './pricing-data.ts'

describe('公开定价展示', () => {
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
