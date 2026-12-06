import { env } from 'cloudflare:workers'
import { seedCatalog } from '@memewhirl/billing'
import { createDb, type Database, plan, planPrice } from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { newId } from '@memewhirl/shared'
import { eq, inArray } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import { customerCatalog } from '../src/features/billing/customer-data.ts'
import { createPricingCache, PRICING_TTL_MS } from '../src/features/marketing/pricing-data.ts'
import { readPricingCatalog } from '../src/features/marketing/pricing-read.ts'
import { pricingData } from '../src/features/seo/structured-data.ts'

it('访客定价、结构化商品与会员购买目录只列三档首发报价，误上架和旧价格均不可见', async () => {
  const db = createDb(env.HYPERDRIVE)
  const refused = createDb(env.HYPERDRIVE_REFUSED)
  const rollback = new Error('rollback catalog fixtures')
  try {
    await expect(
      db.transaction(async (tx) => {
        const fixture = tx as unknown as Database
        await seedCatalog(fixture, { enableNewPrices: true })
        const allowed = ['credits_100', 'credits_300', 'credits_750']
        const packs = await tx
          .update(plan)
          .set({ active: true })
          .where(inArray(plan.key, allowed))
          .returning()
        const [starter] = packs.filter((pack) => pack.key === 'credits_100')
        if (!starter) throw new Error('Missing 100 credit pack')
        await tx
          .update(planPrice)
          .set({ active: true })
          .where(
            inArray(
              planPrice.planId,
              packs.map((p) => p.id),
            ),
          )
        const [extra, monthly] = await tx
          .insert(plan)
          .values([
            {
              key: newId(),
              name: 'Extra pack',
              type: 'credit_pack',
              credits: 999,
              features: DEFAULT_FREE_FEATURES,
            },
            {
              key: newId(),
              name: 'Monthly',
              type: 'subscription',
              credits: 300,
              features: DEFAULT_FREE_FEATURES,
            },
          ])
          .returning()
        if (!extra || !monthly) throw new Error('Missing extra test plans')
        await tx.insert(planPrice).values([
          {
            planId: extra.id,
            provider: 'stripe',
            providerPriceId: newId(),
            amount: 3999,
            currency: 'USD',
          },
          {
            planId: monthly.id,
            provider: 'stripe',
            providerPriceId: newId(),
            amount: 1299,
            currency: 'USD',
            interval: 'month',
          },
          {
            planId: starter.id,
            provider: 'stripe',
            providerPriceId: newId(),
            amount: 699,
            currency: 'USD',
          },
        ])
        const publicCatalog = await readPricingCatalog(fixture, true)
        const billing = await customerCatalog(fixture, [
          { id: 'stripe', available: true, simulated: true },
        ])
        for (const catalog of [publicCatalog, billing]) {
          expect(catalog.plans.map((p) => p.key)).toEqual(allowed)
          expect([...new Set(catalog.prices.map((p) => p.amount))]).toEqual([499, 1299, 2999])
          expect(
            catalog.prices.filter((p) => p.provider === 'stripe').every((p) => p.available),
          ).toBe(true)
        }
        const products = pricingData(publicCatalog, 'https://example.test', 'en')
        expect(products.map((item) => item.productID)).toEqual(allowed)
        expect(
          products.flatMap((item) => [...new Set(item.offers.map((offer) => offer.price))]),
        ).toEqual(['4.99', '12.99', '29.99'])
        const [stripe] = publicCatalog.prices.filter(
          (p) => p.provider === 'stripe' && p.planId === starter.id,
        )
        if (!stripe) throw new Error('Missing Stripe price')
        await tx
          .update(planPrice)
          .set({ providerPriceId: `unsynced:stripe:${stripe.id}` })
          .where(eq(planPrice.id, stripe.id))
        expect(
          (await readPricingCatalog(fixture)).prices.find((p) => p.id === stripe.id)?.available,
        ).toBe(false)
        let now = 1000
        const cached = createPricingCache(publicCatalog, () => now)
        const read = () => readPricingCatalog(fixture, true)
        await cached(read)
        await tx.update(plan).set({ credits: 999 }).where(eq(plan.id, starter.id))
        now += PRICING_TTL_MS - 1
        expect((await cached(read)).plans).toHaveLength(3)
        now++
        expect((await cached(read)).plans.map((p) => p.key)).toEqual(allowed.slice(1))
        now += PRICING_TTL_MS
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
          expect((await cached(() => readPricingCatalog(refused))).plans).toHaveLength(2)
        } finally {
          warn.mockRestore()
        }
        await tx.update(plan).set({ active: false, credits: 100 }).where(eq(plan.id, starter.id))
        expect((await read()).plans.map((p) => p.key)).toEqual(allowed.slice(1))
        await tx.update(plan).set({ active: true }).where(eq(plan.id, starter.id))
        await tx
          .update(planPrice)
          .set({ active: false })
          .where(
            inArray(
              planPrice.planId,
              packs.map((p) => p.id),
            ),
          )
        expect((await read()).plans).toEqual([])
        expect((await customerCatalog(fixture, [])).prices).toEqual([])
        throw rollback
      }),
    ).rejects.toBe(rollback)
  } finally {
    await Promise.all([db.$client.end(), refused.$client.end()])
  }
})
