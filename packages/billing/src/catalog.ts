import { type Database, type Plan, type PlanPrice, plan, planPrice } from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { newId } from '@memewhirl/shared'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { CatalogMappingConflictError, type PaymentProvider } from './provider.ts'

type CatalogPlan = Omit<typeof plan.$inferInsert, 'id'> & {
  prices: { interval: PlanPrice['interval']; amount: number }[]
}

export const CREDIT_PACKS = [
  { credits: 100, amount: 499 },
  { credits: 300, amount: 1299 },
  { credits: 750, amount: 2999 },
].map(
  ({ credits, amount }) =>
    ({
      key: `credits_${credits}`,
      name: `${credits} credits`,
      type: 'credit_pack',
      credits,
      creditExpiryDays: 365,
      rollover: false,
      features: DEFAULT_FREE_FEATURES,
      sort: credits,
      active: true,
      prices: [{ interval: null, amount }],
    }) satisfies CatalogPlan,
)

/** 首版售卖范围由商品及其报价共同确定，运营上架状态只能进一步缩小范围。 */
export function isCreditPackOffer(
  product: Pick<Plan, 'key' | 'type' | 'credits'>,
  price: Pick<PlanPrice, 'interval' | 'amount' | 'currency'>,
) {
  return (
    product.type === 'credit_pack' &&
    price.interval === null &&
    price.currency.toUpperCase() === 'USD' &&
    CREDIT_PACKS.some(
      (pack) =>
        pack.key === product.key &&
        pack.credits === product.credits &&
        pack.prices.some((offer) => offer.amount === price.amount),
    )
  )
}

// 免费层只提供基础权益，没有价格，不能购买。
const FREE_PLAN: CatalogPlan = {
  key: 'free',
  name: 'Free',
  type: 'subscription',
  credits: 0,
  creditExpiryDays: null,
  rollover: false,
  features: DEFAULT_FREE_FEATURES,
  sort: 0,
  active: true,
  prices: [],
}

const PROVIDERS = ['stripe', 'paypal'] as const
function tuple(
  planId: string,
  provider: PlanPrice['provider'],
  interval: PlanPrice['interval'],
  amount: number,
) {
  return and(
    eq(planPrice.planId, planId),
    eq(planPrice.provider, provider),
    interval === null ? isNull(planPrice.interval) : eq(planPrice.interval, interval),
    eq(planPrice.amount, amount),
    eq(planPrice.currency, 'USD'),
  )
}

/** Database only: no provider construction, credentials, or network access. */
export async function seedCatalog(
  db: Database,
  { enableNewPrices = false }: { enableNewPrices?: boolean } = {},
): Promise<void> {
  await db.transaction(async (tx) => {
    // 旧商品单独下架，保留价格映射与历史订单分配，避免把旧订单按新积分数结算。
    await tx
      .update(plan)
      .set({ active: false })
      .where(and(inArray(plan.key, ['pro', 'team', 'credit_pack']), eq(plan.active, true)))
    for (const { prices, active, ...values } of [FREE_PLAN, ...CREDIT_PACKS]) {
      const [localPlan] = await tx
        .insert(plan)
        .values({ ...values, active })
        .onConflictDoUpdate({
          target: plan.key,
          set: {
            ...values,
            // 积分包沿用运营设置的上下架状态，基础权益层保持启用。
            ...(values.key === 'free' && { active: true }),
            // 重跑 seed 保留后台授权；在同一个 upsert 内合并，避免覆盖并发编辑。
            features: sql`excluded.features || jsonb_build_object('models', ${plan.features}->'models')`,
          },
        })
        .returning()
      if (!localPlan) throw new Error('Catalog plan upsert returned no row')
      // The upsert locks the plan until commit, serializing tuple creation across seed runs.
      for (const provider of PROVIDERS) {
        for (const price of prices) {
          const existing = await tx
            .select()
            .from(planPrice)
            .where(tuple(localPlan.id, provider, price.interval, price.amount))
          if (existing.length) continue
          const id = newId()
          await tx.insert(planPrice).values({
            id,
            planId: localPlan.id,
            provider,
            providerPriceId: `unsynced:${provider}:${id}`,
            interval: price.interval,
            amount: price.amount,
            currency: 'USD',
            active: enableNewPrices && localPlan.active,
          })
        }
      }
    }
  })
}

/** Sync only current credit packs; obsolete immutable prices retain their historical mapping. */
export async function syncCatalog(
  db: Database,
  providers: readonly PaymentProvider[],
  // 远端价格已归档、本地却准备出售时的提示；默认打到标准错误
  warn: (message: string) => void = (message) => console.warn(message),
): Promise<number> {
  let synced = 0
  for (const provider of providers) {
    for (const pack of CREDIT_PACKS) {
      const [localPlan] = await db.select().from(plan).where(eq(plan.key, pack.key))
      if (!localPlan) throw new Error(`Seed catalog before syncing ${pack.key}`)
      for (const intended of pack.prices) {
        const prices = await db
          .select()
          .from(planPrice)
          .where(tuple(localPlan.id, provider.id, intended.interval, intended.amount))
        if (prices.length !== 1)
          throw new Error(`Expected one seeded price for ${pack.key}/${provider.id}`)
        const price = prices[0] as PlanPrice
        const existingId = price.providerPriceId.startsWith('unsynced:')
          ? undefined
          : price.providerPriceId
        // 渠道端同时受商品和报价状态约束，本地同步只保存渠道映射。
        const remote = await provider
          .syncPlan({
            plan: localPlan as Plan,
            price: { ...price, active: localPlan.active && price.active },
            ...(existingId ? { providerPriceId: existingId } : {}),
            idempotencyKey: `catalog:${provider.id}:${price.id}`,
          })
          .catch((error: unknown) => {
            // 候选冲突补上目录项，方便执行人对照
            if (error instanceof CatalogMappingConflictError)
              error.catalogItem = `${pack.key} ${intended.interval ?? 'one-time'} ${intended.amount}`
            throw error
          })
        if (!remote.providerPriceId || remote.providerPriceId.startsWith('unsynced:'))
          throw new Error('Provider returned an invalid catalog mapping')
        if (existingId && remote.providerPriceId !== existingId)
          throw new Error('Provider changed an immutable catalog mapping')
        // 同步从不启用本地价格（上下架由运营决定）；本地准备出售、远端却已归档时只停用本地价格并提示，
        // 保留原 Price ID，不会把 Stripe 上已归档的价格当成可售
        const archived = localPlan.active && price.active && remote.active === false
        if (archived)
          warn(
            `${provider.id} price ${remote.providerPriceId} for ${pack.key} is archived on the provider; local price is deactivated. Reactivate it in the provider dashboard (or replace the catalog price) before selling.`,
          )
        if (price.providerPriceId === remote.providerPriceId && !archived) {
          synced++
          continue
        }
        const updated = await db
          .update(planPrice)
          .set({ providerPriceId: remote.providerPriceId, ...(archived ? { active: false } : {}) })
          .where(
            and(eq(planPrice.id, price.id), eq(planPrice.providerPriceId, price.providerPriceId)),
          )
          .returning()
        if (!updated.length) {
          const [current] = await db.select().from(planPrice).where(eq(planPrice.id, price.id))
          if (current?.providerPriceId !== remote.providerPriceId)
            throw new Error('Concurrent catalog mapping changed')
        }
        synced++
      }
    }
  }
  return synced
}
