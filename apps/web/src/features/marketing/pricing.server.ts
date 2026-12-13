import { createPaymentRuntime } from '@memewhirl/billing'
import { log } from '@memewhirl/shared/log'
import type { WebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'
import { readinessOrClosed } from '../billing/payment-readiness.server.ts'
import { pricingCache } from './pricing-cache.server.ts'
import { readPricingCatalog } from './pricing-read.ts'
import { pricingSnapshot } from './pricing-snapshot.ts'

/** 只有公开目录可跨请求复用，支付可用性始终按当前请求计算。 */
export async function readMarketingPricing(
  runtime: Pick<WebRuntime, 'publicDb' | 'config' | 'cache' | 'background'>,
) {
  // 公开页面保留定价内容，支付未配置或配置错误时关闭全部购买入口。
  const providers = readinessOrClosed(() =>
    createPaymentRuntime(runtime.config, templateConfig.billing.providers, {
      appId: templateConfig.billing.appId,
      cache: runtime.cache,
    }),
  )
  // 模拟支付（只在本地与测试环境开启）把未同步的积分包价格也算作可买，目录与真实支付不同：
  // 直接查库、不进共享缓存，免得两种目录互相覆盖；查不到时同样回落到构建快照
  const simulated = providers.some((provider) => 'simulated' in provider && provider.simulated)
  const catalog = simulated
    ? await readPricingCatalog(runtime.publicDb, true).catch((error: unknown) => {
        log.warn('pricing.database_unavailable', { error })
        return pricingSnapshot
      })
    : await pricingCache.read(runtime, pricingSnapshot)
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
