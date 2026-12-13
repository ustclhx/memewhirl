import { createPaymentRuntime } from '@memewhirl/billing'
import { log } from '@memewhirl/shared/log'
import { OPTIONAL_READ_DEADLINE_MS, readWithin } from '../../server/optional-read.ts'
import type { WebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'
import { readinessOrClosed } from '../billing/payment-readiness.server.ts'
import { pricingCache } from './pricing-cache.server.ts'
import type { ProjectPricingData } from './pricing-catalog.project.ts'
import { readPricingCatalog } from './pricing-read.ts'
import { serverPricingSnapshot } from './pricing-snapshot.server.ts'

type PricingRuntime = Pick<WebRuntime, 'db' | 'config' | 'cache' | 'background'>

/**
 * 只有公开目录可跨请求复用，支付可用性始终按当前请求计算。
 * 共享缓存为空或读取超时、只能用构建快照时带 `snapshot: true`：快照里的价格来自构建期（部署构建没有业务库时是
 * 仓库示例），可买状态都未确认。定价页据此先显示加载态并在水合后重新读取，结构化数据不输出套餐报价。
 * 项目附加数据（project）只在服务端使用，不进入公开响应。
 * `cachedOnly`：水合后的快重读只查内存与共享缓存，不调度读库（不唤醒数据库）；模拟支付除外，见 readSimulatedCatalog。
 */
export async function readMarketingPricing(
  runtime: PricingRuntime,
  { cachedOnly = false }: { cachedOnly?: boolean } = {},
) {
  // 公开页面保留定价内容，支付未配置或配置错误时关闭全部购买入口。
  const providers = readinessOrClosed(() =>
    createPaymentRuntime(runtime.config, templateConfig.billing.providers, {
      appId: templateConfig.billing.appId,
      cache: runtime.cache,
    }),
  )
  // 模拟支付（只在本地、预发或冒烟构建开启，见 packages/config/src/billing-mock.ts）把未同步的积分包价格也算作可买，目录与真实支付不同：
  // 直接查库、不进共享缓存，免得两种目录互相覆盖
  const simulated = providers.some((provider) => 'simulated' in provider && provider.simulated)
  const cached = simulated
    ? await readSimulatedCatalog(runtime)
    : await pricingCache.read(runtime, serverPricingSnapshot, { refresh: !cachedOnly })
  const { project: _project, ...catalog } = cached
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
    // 正常命中缓存时不加这个键，水合数据与以前相同
    ...(cached === serverPricingSnapshot ? { snapshot: true as const } : {}),
  }
}

/**
 * 模拟支付的目录（只在本地、预发或冒烟构建开启，见 packages/config/src/billing-mock.ts）：每次直读业务库，只等首屏截止时间（与共享缓存读取同为
 * OPTIONAL_READ_DEADLINE_MS），超时或出错回落构建快照（快照态）。模拟目录不写任何共享缓存。
 * 自动重读策略：快重读（cachedOnly）同样做一次受截止时间保护的直读——模拟目录没有共享缓存可查，
 * 不读库就永远拿不到正式目录；首读一时变慢后，自动重读据此恢复。
 */
async function readSimulatedCatalog(runtime: PricingRuntime) {
  const read = readPricingCatalog(runtime.db, undefined, { simulated: true })
  try {
    const result = await readWithin(read, OPTIONAL_READ_DEADLINE_MS)
    if (result.done) return result.value
    // 读库有自己的 3 秒截止，超时后结果作废；这里只防止迟到的失败成为未处理的 rejection
    read.catch(() => {})
    log.warn('pricing.database_slow', { deadlineMs: OPTIONAL_READ_DEADLINE_MS })
  } catch (error) {
    log.warn('pricing.database_unavailable', { error })
  }
  return serverPricingSnapshot
}

/** 项目附加数据的服务端读取：与公开目录同一份缓存与快照（pricing-catalog.project.ts）。 */
export async function readProjectPricing(
  runtime: Omit<PricingRuntime, 'config'>,
): Promise<ProjectPricingData | undefined> {
  return (await pricingCache.read(runtime, serverPricingSnapshot)).project
}
