import { createDb } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import type { Plugin } from 'vite'
import { CREDIT_PACKS } from '../../../packages/billing/src/catalog.ts'
import type { PricingCatalog } from '../src/features/marketing/pricing-data.ts'
import { readPricingCatalog } from '../src/features/marketing/pricing-read.ts'
import { templateConfig } from '../src/server/template-config.ts'

/** CI 无数据库时使用项目积分包目录，展示价格不作为结账凭据。 */
export function defaultPricingCatalog(): PricingCatalog {
  return {
    plans: CREDIT_PACKS.map((plan) => ({
      id: `catalog:${plan.key}`,
      key: plan.key,
      name: plan.name,
      type: plan.type,
      credits: plan.credits,
      creditExpiryDays: plan.creditExpiryDays,
      features: plan.features,
    })),
    prices: CREDIT_PACKS.flatMap((plan) =>
      templateConfig.billing.providers.flatMap((provider) =>
        plan.prices.map((price) => ({
          ...price,
          id: `catalog:${plan.key}:${provider}:${price.interval}`,
          planId: `catalog:${plan.key}`,
          provider,
          currency: 'USD',
          active: plan.active,
          available: false,
        })),
      ),
    ),
  }
}

export async function buildPricingSnapshot(connectionString?: string): Promise<PricingCatalog> {
  try {
    if (!connectionString) throw new Error('No build database configured')
    // 构建脚本拥有此连接；业务公开读取只借用运行时 facade。
    const db = createDb(connectionString)
    try {
      const catalog = await readPricingCatalog(db)
      // 快照来自构建环境，只能展示。购买资格在当前环境成功读取目录后计算。
      return { ...catalog, prices: catalog.prices.map((price) => ({ ...price, available: false })) }
    } finally {
      await db.$client.end({ timeout: 1 })
    }
  } catch {
    log.warn('pricing.build_fallback', { message: '构建期套餐读取失败，使用项目积分包目录' })
    return defaultPricingCatalog()
  }
}

// TanStack Start 构建会重新加载 Vite 配置；同一构建进程只读取数据库一次。
const buildState = globalThis as typeof globalThis & {
  __saasPricingSnapshot?: Promise<PricingCatalog>
}

export function pricingSnapshotPlugin(connectionString?: string): Plugin {
  let snapshot: PricingCatalog
  return {
    name: 'saas:pricing-snapshot',
    async config(_config, { command }) {
      if (command === 'build') {
        buildState.__saasPricingSnapshot ??= buildPricingSnapshot(connectionString)
        snapshot = await buildState.__saasPricingSnapshot
      } else {
        snapshot = defaultPricingCatalog()
      }
      // 客户端与服务端共用的公开快照不含项目附加数据（pricing-catalog.project.ts），浏览器产物里没有它
      const { project: _project, ...publicSnapshot } = snapshot
      return { define: { __PRICING_SNAPSHOT__: JSON.stringify(publicSnapshot) } }
    },
    // 项目附加数据只注入服务端环境（pricing-snapshot.server.ts）
    configEnvironment(name) {
      if (name === 'client') return
      return {
        define: {
          __PRICING_PROJECT_SNAPSHOT__:
            snapshot?.project === undefined ? 'undefined' : JSON.stringify(snapshot.project),
        },
      }
    },
    applyToEnvironment: (environment) => environment.name === 'ssr',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'pricing-snapshot.json',
        source: JSON.stringify(snapshot, null, 2),
      })
    },
  }
}
