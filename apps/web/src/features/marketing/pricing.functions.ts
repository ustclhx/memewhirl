import { createServerFn } from '@tanstack/react-start'
import { withBilling } from '../../server/feature-gates.ts'
import { publicRead } from '../../server/public-read.ts'
import { getWebRuntime } from '../../server/runtime.ts'

/**
 * 公开定价目录。`cachedOnly: true` 用于冷缓存首访水合后的快重读：只查内存与共享缓存，不调度读库，
 * 重读次数再多也不唤醒数据库（docs/runbooks/production-neon.md §4）。这是生产行为；本地、预发或冒烟构建
 * 开启模拟支付（BILLING_MOCK=enabled 且 PAYMENT_MODE=test，见 packages/config/src/billing-mock.ts）时，快重读改为一次限时直读（模拟目录不进共享缓存，见 pricing.server.ts readSimulatedCatalog）。
 */
export const getMarketingPricing = createServerFn({ method: 'GET' })
  .middleware([publicRead, withBilling])
  .inputValidator((input: { cachedOnly?: boolean } | undefined) => ({
    cachedOnly: input?.cachedOnly === true,
  }))
  .handler(async ({ data }) => {
    const { readMarketingPricing } = await import('./pricing.server.ts')
    return readMarketingPricing(getWebRuntime(), data)
  })
