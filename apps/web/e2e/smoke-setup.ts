import { isCreditPackOffer, seedCatalog } from '@memewhirl/billing'
import { createDb, type Database, member, plan, planPrice, purchase, user } from '@memewhirl/db'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { and, count, eq } from 'drizzle-orm'

export const smokePackKey = 'credits_100'

/** 冒烟只写本机 worktree 库或 CI 的一次性 memewhirl_ci_e2e 库 */
function smokeDatabaseUrl() {
  const connectionString = readLocalEnv('MIGRATION_DATABASE_URL')
  if (!connectionString) throw new Error('Smoke requires an isolated local database')
  const url = new URL(connectionString)
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !(url.pathname.startsWith('/memewhirl_wt_') || url.pathname === '/memewhirl_ci_e2e')
  )
    throw new Error('Smoke requires a worktree database or memewhirl_ci_e2e on localhost')
  for (const binding of ['HYPERDRIVE', 'HYPERDRIVE_CACHED']) {
    const value = readLocalEnv(`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_${binding}`)
    if (!value) throw new Error(`Smoke requires an explicit local ${binding} connection`)
    const appUrl = new URL(value)
    if (appUrl.host !== url.host || appUrl.pathname !== url.pathname)
      throw new Error('Smoke migration and application connections must use the same database')
  }
  return connectionString
}

async function smokeOffer(db: Database) {
  const offers = await db
    .select({ product: plan, price: planPrice })
    .from(plan)
    .innerJoin(planPrice, eq(planPrice.planId, plan.id))
    .where(and(eq(plan.key, smokePackKey), eq(planPrice.provider, 'stripe')))
  const launchOffers = offers.filter(({ product, price }) => isCreditPackOffer(product, price))
  const [offer] = launchOffers
  if (!offer || launchOffers.length !== 1)
    throw new Error('Smoke requires exactly one Stripe quote for the 100-credit pack')
  return offer
}

export async function setSmokePriceActive(active: boolean) {
  const db = createDb({ connectionString: smokeDatabaseUrl() })
  try {
    const { price } = await smokeOffer(db)
    await db.update(planPrice).set({ active }).where(eq(planPrice.id, price.id))
  } finally {
    await db.$client.end()
  }
}

/** 该邮箱账号所在空间的全部订单数（含待付款），用于确认同一次购买意图只建一个订单。 */
export async function countSmokePurchases(email: string) {
  const db = createDb({ connectionString: smokeDatabaseUrl() })
  try {
    const [row] = await db
      .select({ n: count() })
      .from(purchase)
      .innerJoin(member, eq(member.organizationId, purchase.workspaceId))
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(user.email, email))
    return row?.n ?? 0
  } finally {
    await db.$client.end()
  }
}

export default async function setup() {
  const connectionString = smokeDatabaseUrl()
  const db = createDb({ connectionString })
  try {
    await seedCatalog(db)
    const { product, price } = await smokeOffer(db)
    // 先于公开定价用例上架，避免定价缓存读到未启用的报价。
    await db.transaction(async (tx) => {
      await tx.update(plan).set({ active: true }).where(eq(plan.id, product.id))
      await tx.update(planPrice).set({ active: true }).where(eq(planPrice.id, price.id))
    })
    return async () => {
      const cleanup = createDb({ connectionString })
      try {
        // 保留订单引用的报价，并恢复测试前的上下架状态。
        await cleanup.transaction(async (tx) => {
          await tx.update(plan).set({ active: product.active }).where(eq(plan.id, product.id))
          await tx.update(planPrice).set({ active: price.active }).where(eq(planPrice.id, price.id))
        })
      } finally {
        await cleanup.$client.end()
      }
    }
  } finally {
    await db.$client.end()
  }
}
