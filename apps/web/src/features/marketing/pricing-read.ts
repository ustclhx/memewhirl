import type { Database } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import { readCreditPackCatalog } from '../billing/catalog.ts'
import type { PricingCatalog } from './pricing-data.ts'

/** 公开展示只保留有效价格；支付可用性由每次请求的运行时配置决定。 */
export async function readPricingCatalog(db: Database, simulated = false): Promise<PricingCatalog> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      readCreditPackCatalog(db, () => simulated).then((catalog) => ({ ...catalog, providers: [] })),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Pricing database timeout')), 3000)
      }),
    ])
  } catch (error) {
    log.warn('pricing.database_unavailable', { error })
    throw error
  } finally {
    clearTimeout(timer)
  }
}
