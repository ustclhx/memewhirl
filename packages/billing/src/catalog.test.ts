import { type Database, plan, planPrice } from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { SQL } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { seedCatalog, syncCatalog } from './catalog.ts'
import {
  CatalogMappingConflictError,
  type PaymentProvider,
  type PlanSyncInput,
} from './provider.ts'

vi.mock('drizzle-orm', async (original) => ({
  ...(await original<typeof import('drizzle-orm')>()),
  eq: (column: { name: string }, value: unknown) => (row: Record<string, unknown>) =>
    row[column.name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())] === value,
  inArray: (column: { name: string }, values: unknown[]) => (row: Record<string, unknown>) =>
    values.includes(
      row[column.name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())],
    ),
  isNull: (column: { name: string }) => (row: Record<string, unknown>) => row[column.name] === null,
  and:
    (...filters: ((row: Record<string, unknown>) => boolean)[]) =>
    (row: Record<string, unknown>) =>
      filters.every((filter) => filter(row)),
}))

type Row = Record<string, unknown>
function memoryDb() {
  const plans: Row[] = []
  const prices: Row[] = []
  let inTransaction = false
  const rows = (table: unknown) => (table === plan ? plans : prices)
  const api = {
    async transaction(fn: (tx: unknown) => Promise<void>) {
      inTransaction = true
      try {
        await fn(api)
      } finally {
        inTransaction = false
      }
    },
    insert(table: unknown) {
      return {
        values(value: Row) {
          if (table === planPrice) {
            prices.push({ ...value })
            return Promise.resolve()
          }
          return {
            onConflictDoUpdate({ set }: { set: Row }) {
              return {
                async returning() {
                  let row = plans.find((p) => p.key === value.key)
                  if (row) {
                    // SQL 合并的实际行为由 catalog.postgres.test.ts 验证；这里只模拟 upsert。
                    const features =
                      set.features instanceof SQL
                        ? { ...(value.features as Row), models: (row.features as Row).models }
                        : set.features
                    Object.assign(row, set, { features })
                  } else {
                    row = { ...value, id: crypto.randomUUID() }
                    plans.push(row)
                  }
                  return [row]
                },
              }
            },
          }
        },
      }
    },
    select() {
      return {
        from(table: unknown) {
          return {
            async where(filter: (row: Row) => boolean) {
              return rows(table)
                .filter(filter)
                .map((r) => ({ ...r }))
            },
          }
        },
      }
    },
    update(table: unknown) {
      return {
        set(value: Row) {
          return {
            where(filter: (row: Row) => boolean) {
              const matched = rows(table).filter(filter)
              for (const row of matched) Object.assign(row, value)
              return {
                async returning() {
                  return matched
                },
              }
            },
          }
        },
      }
    },
  }
  return { db: api as unknown as Database, plans, prices, inTransaction: () => inTransaction }
}
function provider(id: 'stripe' | 'paypal', callback?: (input: PlanSyncInput) => void) {
  return {
    id,
    syncPlan: vi.fn(async (input: PlanSyncInput) => {
      callback?.(input)
      return { providerPriceId: input.providerPriceId ?? `${id}:${input.price.id}` }
    }),
  } as unknown as PaymentProvider
}

describe('offline catalog', () => {
  it('reuses immutable tuples across repeated seed and sync, excluding free and historical prices', async () => {
    const state = memoryDb()
    await seedCatalog(state.db)
    const free = state.plans.find((p) => p.key === 'free')
    expect(free?.features).toEqual(DEFAULT_FREE_FEATURES)
    expect(state.prices).toHaveLength(6)
    expect(
      state.prices.every((p) => !p.active && String(p.providerPriceId).startsWith('unsynced:')),
    ).toBe(true)
    const stripe = provider('stripe', () => expect(state.inTransaction()).toBe(false))
    const paypal = provider('paypal')
    await syncCatalog(state.db, [stripe, paypal])
    const before = structuredClone(state.prices)
    state.prices.push({
      ...before[0],
      id: crypto.randomUUID(),
      amount: 123,
      providerPriceId: 'old-immutable',
    })
    await seedCatalog(state.db)
    await syncCatalog(state.db, [stripe, paypal])
    expect(state.plans).toHaveLength(4)
    expect(state.prices.slice(0, 6)).toEqual(before)
    expect(state.prices).toHaveLength(7)
    for (const adapter of [stripe, paypal]) {
      const calls = vi.mocked(adapter.syncPlan).mock.calls
      expect(calls).toHaveLength(6)
      expect(calls.every(([i]) => i.plan.key !== 'free' && !i.price.active)).toBe(true)
      expect(
        calls
          .slice(3)
          .every(([i]) => i.providerPriceId && !i.providerPriceId.startsWith('unsynced:')),
      ).toBe(true)
      expect(calls[0]?.[0].idempotencyKey).toBe(calls[3]?.[0].idempotencyKey)
    }
  })

  it('retires legacy plans without altering their historical prices', async () => {
    const state = memoryDb()
    for (const key of ['pro', 'team', 'credit_pack']) {
      state.plans.push({ id: key, key, active: true, credits: 1000 })
      for (const active of [true, false])
        state.prices.push({ planId: key, active, providerPriceId: `historical:${key}:${active}` })
    }
    await seedCatalog(state.db)
    await seedCatalog(state.db)
    for (const key of ['pro', 'team', 'credit_pack']) {
      expect(state.plans.find((row) => row.key === key)).toMatchObject({
        active: false,
        credits: 1000,
      })
      expect(state.prices.filter((row) => row.planId === key)).toEqual([
        { planId: key, active: true, providerPriceId: `historical:${key}:true` },
        { planId: key, active: false, providerPriceId: `historical:${key}:false` },
      ])
    }
    expect(
      state.plans.filter((p) => p.active && p.type === 'credit_pack').map((p) => p.credits),
    ).toEqual([100, 300, 750])
  })

  it('publishes new prices on request and preserves existing price and pack states', async () => {
    const state = memoryDb()
    await seedCatalog(state.db, { enableNewPrices: true })
    expect(state.prices).toHaveLength(6)
    expect(state.prices.every((price) => price.active)).toBe(true)
    const pack = state.plans.find((row) => row.key === 'credits_100')
    const price = state.prices.find((row) => row.planId !== pack?.id)
    if (!pack || !price) throw new Error('Missing seeded pack or price')
    pack.active = false
    price.active = false
    await seedCatalog(state.db, { enableNewPrices: true })
    await seedCatalog(state.db)
    expect(pack.active).toBe(false)
    expect(price.active).toBe(false)
    expect(state.prices.filter((row) => row.active)).toHaveLength(5)
  })

  it('preserves price states during initial mapping and resync, including a delisted pack', async () => {
    const state = memoryDb()
    await seedCatalog(state.db, { enableNewPrices: true })
    const stripe = provider('stripe')
    const pack = state.plans.find((row) => row.key === 'credits_100')
    const [first, second, third] = state.prices.filter((row) => row.provider === 'stripe')
    if (!pack || !first || !second || !third) throw new Error('Missing seeded prices')
    second.active = false
    await syncCatalog(state.db, [stripe])
    expect(second).toMatchObject({ active: false, providerPriceId: `stripe:${second.id}` })
    pack.active = false
    third.active = false
    await syncCatalog(state.db, [stripe])
    expect([first.active, second.active, third.active]).toEqual([true, false, false])
    expect(
      vi
        .mocked(stripe.syncPlan)
        .mock.calls.slice(-3)
        .map(([input]) => input.price.active),
    ).toEqual([false, false, false])
  })

  it('preserves an operator change made while the first provider mapping is in flight', async () => {
    const state = memoryDb()
    await seedCatalog(state.db)
    const [pending] = state.prices
    if (!pending) throw new Error('Missing seeded price')
    const stripe = provider('stripe', ({ price }) => {
      if (price.id === pending.id) pending.active = true
    })
    await syncCatalog(state.db, [stripe])
    expect(pending).toMatchObject({ active: true, providerPriceId: `stripe:${pending.id}` })
  })

  it('commits successful mappings and retries the remaining placeholders without publishing prices', async () => {
    const state = memoryDb()
    await seedCatalog(state.db)
    const stripe = provider('stripe')
    vi.mocked(stripe.syncPlan)
      .mockImplementationOnce(async (i) => ({ providerPriceId: `stripe:${i.price.id}` }))
      .mockRejectedValueOnce(new Error('platform failure'))
    await expect(syncCatalog(state.db, [stripe])).rejects.toThrow('platform failure')
    expect(
      state.prices.filter((p) => !String(p.providerPriceId).startsWith('unsynced:')),
    ).toHaveLength(1)
    expect(state.prices.every((p) => !p.active)).toBe(true)
    await seedCatalog(state.db)
    await syncCatalog(state.db, [stripe])
    expect(
      state.prices.filter((p) => !String(p.providerPriceId).startsWith('unsynced:')),
    ).toHaveLength(3)
    expect(state.prices.every((p) => !p.active)).toBe(true)
  })

  it('Stripe 已归档的价格：保留原 Price ID；本地已上架的停用并提示，本地未上架的不提示', async () => {
    const state = memoryDb()
    await seedCatalog(state.db)
    await syncCatalog(state.db, [provider('stripe')], () => {})
    const [listed, unlisted] = state.prices.filter((p) => p.provider === 'stripe')
    if (!listed || !unlisted) throw new Error('missing stripe pack prices')
    const mapped = [listed.providerPriceId, unlisted.providerPriceId]
    // 运营只上架了第一条；远端两条都已归档
    listed.active = true
    const archived = {
      id: 'stripe',
      syncPlan: vi.fn(async (input: PlanSyncInput) => ({
        providerPriceId: input.providerPriceId ?? `stripe:${input.price.id}`,
        active: input.price.id !== listed.id && input.price.id !== unlisted.id,
      })),
    } as unknown as PaymentProvider
    const warnings: string[] = []
    await syncCatalog(state.db, [archived], (message) => warnings.push(message))
    expect([listed.providerPriceId, unlisted.providerPriceId]).toEqual(mapped)
    expect([listed.active, unlisted.active]).toEqual([false, false])
    expect(warnings).toEqual([expect.stringContaining(`${mapped[0]}`)])
    expect(warnings[0]).toContain('archived')
  })

  it('候选冲突：补上目录项后原样抛出，这一项不回写、保持停用', async () => {
    const state = memoryDb()
    await seedCatalog(state.db)
    const stripe = provider('stripe')
    vi.mocked(stripe.syncPlan).mockRejectedValueOnce(
      new CatalogMappingConflictError({
        provider: 'stripe',
        planPriceId: 'local-price',
        container: 'memewhirl_plan_x',
        candidates: ['price_a', 'price_b'],
      }),
    )
    const error = await syncCatalog(state.db, [stripe]).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(CatalogMappingConflictError)
    expect((error as CatalogMappingConflictError).catalogItem).toMatch(
      /^\w+ (month|year|one-time) \d+$/,
    )
    expect((error as CatalogMappingConflictError).instructions()[0]).toContain('price_a, price_b')
    expect(state.prices.every((p) => !p.active)).toBe(true)
  })

  it('propagates immutable remote mismatch without recreating or rewriting the mapping', async () => {
    const state = memoryDb()
    await seedCatalog(state.db)
    const stripe = provider('stripe')
    await syncCatalog(state.db, [stripe])
    const before = structuredClone(state.prices)
    vi.mocked(stripe.syncPlan).mockRejectedValueOnce(new Error('Immutable price mismatch'))
    await expect(syncCatalog(state.db, [stripe])).rejects.toThrow('Immutable price mismatch')
    expect(state.prices).toEqual(before)
    expect(vi.mocked(stripe.syncPlan).mock.lastCall?.[0].providerPriceId).toBe(
      before[0]?.providerPriceId,
    )
  })
})
