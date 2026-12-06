import { createDb, plan, planPrice } from '@memewhirl/db'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { seedCatalog, syncCatalog } from './catalog.ts'
import type { PaymentProvider, PlanSyncInput } from './provider.ts'

const url = readLocalEnv('CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE')
const migrationUrl = readLocalEnv('MIGRATION_DATABASE_URL')
if (!url || !migrationUrl)
  throw new Error('Catalog tests require both isolated worktree database URLs')
const app = new URL(url)
const migration = new URL(migrationUrl)
if (
  app.host !== migration.host ||
  app.pathname !== migration.pathname ||
  !(
    /^\/memewhirl_wt_[a-z0-9_]+$/.test(app.pathname) ||
    (process.env.CI && app.pathname === '/memewhirl_ci')
  )
)
  throw new Error('Catalog tests require matching isolated memewhirl_wt_* databases')
const db = createDb({ connectionString: url })
afterAll(() => db.$client.end())
function provider(id: 'stripe' | 'paypal') {
  return {
    id,
    syncPlan: vi.fn(async (input: PlanSyncInput) => ({
      providerPriceId: input.providerPriceId ?? `mock:${id}:${input.price.id}`,
    })),
  } as unknown as PaymentProvider
}

describe('catalog on isolated PostgreSQL', () => {
  it('preserves admin model permissions and delisted packs across repeated and concurrent seeds', async () => {
    await seedCatalog(db)
    const before = await db
      .select()
      .from(plan)
      .where(inArray(plan.key, ['free', 'credits_100', 'credits_300']))
    const grants = { free: ['text-example', 'retired-model'], credits_100: ['*'], credits_300: [] }
    try {
      for (const row of before) {
        await db
          .update(plan)
          .set({
            features: { ...row.features, models: grants[row.key as keyof typeof grants] },
            ...(row.key === 'credits_100' && { active: false }),
          })
          .where(eq(plan.id, row.id))
      }
      await Promise.all([seedCatalog(db), seedCatalog(db)])
      await seedCatalog(db)
      const after = await db
        .select()
        .from(plan)
        .where(inArray(plan.key, ['free', 'credits_100', 'credits_300']))
      expect(after.find((row) => row.key === 'credits_100')?.active).toBe(false)
      for (const row of after)
        expect(row.features.models).toEqual(grants[row.key as keyof typeof grants])
    } finally {
      for (const row of before)
        await db
          .update(plan)
          .set({ features: row.features, active: row.active })
          .where(eq(plan.id, row.id))
    }
  })

  it('serializes concurrent seeds, preserves historical prices, and retries partial sync', async () => {
    await Promise.all([seedCatalog(db), seedCatalog(db)])
    // Roll back mock mappings and historical fixture, retaining the seeded catalog.
    const rollback = new Error('rollback catalog fixture')
    await expect(
      db.transaction(async (tx) => {
        const fixture = tx as unknown as typeof db
        await seedCatalog(fixture)
        const plans = await tx
          .select()
          .from(plan)
          .where(inArray(plan.key, ['free', 'credits_100', 'credits_300', 'credits_750']))
        const catalogIds = plans.map((p) => p.id)
        expect(plans.find((p) => p.key === 'free')?.features).toEqual(DEFAULT_FREE_FEATURES)
        expect(
          plans.filter((p) =>
            ['free', 'credits_100', 'credits_300', 'credits_750'].includes(p.key),
          ),
        ).toHaveLength(4)
        let prices = await tx
          .select()
          .from(planPrice)
          .where(inArray(planPrice.planId, catalogIds))
          .orderBy(planPrice.id)
        expect(prices).toHaveLength(6)
        const first = prices[0]
        if (!first) throw new Error('Missing seeded price')
        const [historical] = await tx
          .insert(planPrice)
          .values({
            ...first,
            id: crypto.randomUUID(),
            amount: 123,
            providerPriceId: `historical:${crypto.randomUUID()}`,
          })
          .returning()
        const stripe = provider('stripe')
        const paypal = provider('paypal')
        // 只数上架同步：第二条上架同步失败（调价后对同槽位旧价的停用同步不计入）
        let listings = 0
        vi.mocked(stripe.syncPlan).mockImplementation(async (i) => {
          if (i.price.active && ++listings === 2) throw new Error('partial failure')
          return { providerPriceId: i.providerPriceId ?? `mock:stripe:${i.price.id}` }
        })
        await expect(syncCatalog(fixture, [stripe, paypal])).rejects.toThrow('partial failure')
        prices = await tx
          .select()
          .from(planPrice)
          .where(inArray(planPrice.planId, catalogIds))
          .orderBy(planPrice.id)
        const currentPrices = prices.filter((p) => p.id !== historical?.id)
        expect(
          currentPrices.filter((p) => !p.providerPriceId.startsWith('unsynced:')),
        ).toHaveLength(1)
        expect(currentPrices.filter((p) => p.providerPriceId.startsWith('unsynced:'))).toHaveLength(
          5,
        )
        // 同步成功的那条随即上架，其余仍是停用的占位
        expect(currentPrices.filter((p) => p.active).map((p) => p.providerPriceId)).toEqual(
          currentPrices
            .filter((p) => !p.providerPriceId.startsWith('unsynced:'))
            .map((p) => p.providerPriceId),
        )
        await syncCatalog(fixture, [stripe, paypal])
        const before = await tx
          .select()
          .from(planPrice)
          .where(inArray(planPrice.planId, catalogIds))
          .orderBy(planPrice.id)
        // 全部同步成功后三档积分包在两个渠道都上架
        expect(before.filter((p) => p.id !== historical?.id).every((p) => p.active)).toBe(true)
        await seedCatalog(fixture)
        await syncCatalog(fixture, [stripe, paypal])
        expect(
          await tx
            .select()
            .from(planPrice)
            .where(inArray(planPrice.planId, catalogIds))
            .orderBy(planPrice.id),
        ).toEqual(before)
        expect(
          await tx
            .select()
            .from(planPrice)
            .where(eq(planPrice.id, historical?.id ?? '')),
        ).toEqual([historical])
        throw rollback
      }),
    ).rejects.toBe(rollback)
  })
})
