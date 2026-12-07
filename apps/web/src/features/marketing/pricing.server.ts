import { createPaymentRuntime } from '@memewhirl/billing'
import type { WebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'
import { readinessOrClosed } from '../billing/payment-readiness.server.ts'
import { createPricingCache } from './pricing-data.ts'
import { readPricingCatalog } from './pricing-read.ts'
import { pricingSnapshot } from './pricing-snapshot.ts'

const readRealPrices = createPricingCache(pricingSnapshot)
const readSimulatedPrices = createPricingCache(pricingSnapshot)

/** 数据库不可达和支付未配置时，公开页仍展示快照并禁用购买。 */
export async function readMarketingPricing(
  runtime: Pick<WebRuntime, 'publicDb' | 'config' | 'cache'>,
) {
  // 公开页面保留定价内容，支付未配置或配置错误时关闭全部购买入口。
  const providers = readinessOrClosed(() =>
    createPaymentRuntime(runtime.config, templateConfig.billing.providers, {
      appId: templateConfig.billing.appId,
      cache: runtime.cache,
    }),
  )
  const simulated = providers.some((provider) => 'simulated' in provider && provider.simulated)
  const readCached = simulated ? readSimulatedPrices : readRealPrices
  const catalog = await readCached(() => readPricingCatalog(runtime.publicDb, simulated))
  return {
    ...catalog,
    providers,
    // 未启用渠道（如暂停的 PayPal）的历史报价不进公开页
    prices: catalog.prices
      .filter((price) =>
        (templateConfig.billing.providers as readonly string[]).includes(price.provider),
      )
      .map((price) => ({
        ...price,
        available: price.available && providers.some((p) => p.id === price.provider && p.available),
      })),
  }
}
