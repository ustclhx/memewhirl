import { env } from 'cloudflare:workers'
import { seedCatalog } from '@memewhirl/billing'
import { createDb, type Database, plan, planPrice } from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import type { KeyValueStore } from '@memewhirl/platform'
import { newId } from '@memewhirl/shared'
import { eq, inArray, sql } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import { customerCatalog } from '../src/features/billing/customer-data.ts'
import {
  CATALOG_REFRESH_MS,
  createPricingCache,
  type PricingCacheEntry,
} from '../src/features/marketing/pricing-cache.server.ts'
import { readPricingCatalog } from '../src/features/marketing/pricing-read.ts'
import { pricingData } from '../src/features/seo/structured-data.ts'
import { adminCache } from './admin-test-resources.ts'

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
        const publicCatalog = await readPricingCatalog(fixture, undefined, { simulated: true })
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
        // 公开定价缓存：先给快照并在后台查库，满刷新间隔后先返回旧目录、后台刷新完成后才换新目录；
        // 数据库不可达时继续展示上次成功读到的目录
        let now = 1000
        const cached = createPricingCache(() => now)
        const tasks: Promise<unknown>[] = []
        const runtime = {
          cache: adminCache,
          db: fixture,
          background: { waitUntil: (task: Promise<unknown>) => tasks.push(task) },
        }
        const keys = async () => (await cached.read(runtime, publicCatalog)).plans.map((p) => p.key)
        expect(await keys()).toEqual(allowed)
        await Promise.all(tasks)
        await tx.update(plan).set({ credits: 999 }).where(eq(plan.id, starter.id))
        now += CATALOG_REFRESH_MS
        expect(await keys()).toEqual(allowed)
        await Promise.all(tasks)
        expect(await keys()).toEqual(allowed.slice(1))
        now += CATALOG_REFRESH_MS
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        try {
          runtime.db = refused
          expect(await keys()).toEqual(allowed.slice(1))
          await Promise.all(tasks)
          expect(await keys()).toEqual(allowed.slice(1))
        } finally {
          warn.mockRestore()
          runtime.db = fixture
        }
        await tx.update(plan).set({ active: false, credits: 100 }).where(eq(plan.id, starter.id))
        expect(
          (await readPricingCatalog(fixture, undefined, { simulated: true })).plans.map(
            (p) => p.key,
          ),
        ).toEqual(allowed.slice(1))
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
        expect((await readPricingCatalog(fixture, undefined, { simulated: true })).plans).toEqual(
          [],
        )
        expect((await customerCatalog(fixture, [])).prices).toEqual([])
        throw rollback
      }),
    ).rejects.toBe(rollback)
  } finally {
    await Promise.all([db.$client.end(), refused.$client.end()])
  }
})

it('读库开始时间在拿到连接、开启事务后记：先发起、后拿到连接的读取（冷连接握手、热连接排队）仍按较新写入', async () => {
  const db = createDb(env.HYPERDRIVE)
  // 只有一个连接的池：被占用时后来的读取排队等连接（热连接乱序）
  const single = createDb(env.HYPERDRIVE, { max: 1 })
  let value: string | null = null
  const cache = {
    get: async () => (value === null ? null : JSON.parse(value)),
    put: async (_key: string, next: string) => {
      value = next
    },
    delete: async () => {},
  } as unknown as KeyValueStore
  // 项目目录只列固定的积分包，用写入共享缓存的读库开始时间判断哪一次读取被当作较新
  const sharedFetchedAt = () =>
    value === null ? undefined : (JSON.parse(value) as PricingCacheEntry).fetchedAt
  try {
    let now = 100_000
    // 冷连接：读取先发起，等握手（这里用闸门代替）完成后才开启事务
    let openHandshake!: () => void
    const handshake = new Promise<void>((resolve) => {
      openHandshake = resolve
    })
    const cold = createPricingCache(() => now).refresh(cache, async (started) => {
      await handshake
      return readPricingCatalog(db, started)
    })
    now += 300
    await createPricingCache(() => now).refresh(cache, (started) => readPricingCatalog(db, started))
    expect(sharedFetchedAt()).toBe(100_300)
    now += 300
    openHandshake()
    await cold
    expect(sharedFetchedAt()).toBe(100_600)

    // 热连接排队：唯一的连接被占着，读取先发起、排队，拿到连接后才开启事务
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let occupied!: () => void
    const busy = new Promise<void>((resolve) => {
      occupied = resolve
    })
    const blocker = single.transaction(async (tx) => {
      await tx.execute(sql`select 1`)
      occupied()
      await held
    })
    await busy
    now += 300
    const queued = createPricingCache(() => now).refresh(cache, (started) =>
      readPricingCatalog(single, started),
    )
    now += 300
    await createPricingCache(() => now).refresh(cache, (started) => readPricingCatalog(db, started))
    expect(sharedFetchedAt()).toBe(101_200)
    now += 300
    release()
    await blocker
    await queued
    expect(sharedFetchedAt()).toBe(101_500)
  } finally {
    await Promise.all([db.$client.end(), single.$client.end()])
  }
})
