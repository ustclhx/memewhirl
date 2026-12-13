import type { Database } from '@memewhirl/db'
import { readCreditPackCatalog } from '../billing/catalog.ts'
import { readProjectPricingData } from './pricing-catalog.project.ts'
import type { PricingCatalog } from './pricing-data.ts'

/** 读库截止：超时的读取结果作废（不进内存、不写共享缓存），确认写的等待时间据此计算（pricing-cache.server.ts）。 */
export const PRICING_READ_TIMEOUT_MS = 3000

/** 目录读取所在的只读事务：套餐、价格与项目附加数据出自同一个数据库快照。 */
export type PricingReader = Parameters<Parameters<Database['transaction']>[0]>[0]

/**
 * 公开展示只保留有效价格；支付可用性由每次请求的运行时配置决定。
 * 本项目只卖积分包：目录取自 features/billing/catalog.ts 的 readCreditPackCatalog（与结账同一套筛选）。
 * `simulated` 只在本地、预发或冒烟构建开启模拟支付（billing-mock.ts）时为真，把未同步的积分包价格也算作可买，这份目录不进共享缓存（pricing.server.ts）。
 * 在可重复读的只读事务里读：套餐、价格与项目附加数据看到同一个快照，不会拼出半新半旧的目录。
 * 调用方须传不经查询缓存的连接（业务库 `runtime.db`）：共享缓存按读库开始时间比较新旧（pricing-cache.server.ts）。
 * `started` 在拿到连接、开启只读事务之后、第一条查询之前调用：可重复读的快照在第一条查询时确定，
 * 这是应用侧能记到的最贴近快照的时刻；连接握手、排队的等待不算进去。它仍是近似：记时与快照之间还有一次往返。
 */
export async function readPricingCatalog(
  db: Database,
  started?: () => void,
  { simulated = false }: { simulated?: boolean } = {},
): Promise<PricingCatalog> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      db.transaction(
        (tx) => {
          started?.()
          return read(tx, simulated)
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Pricing database timeout')),
          PRICING_READ_TIMEOUT_MS,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function read(tx: PricingReader, simulated: boolean): Promise<PricingCatalog> {
  const catalog = await readCreditPackCatalog(tx, () => simulated)
  const project = await readProjectPricingData(tx)
  // 母版没有附加数据时不写这个键，缓存与快照内容与以前相同
  return { ...catalog, ...(project === undefined ? {} : { project }) }
}
