import { freeGenerationUsage, setting } from '@memewhirl/db'
import { newId } from '@memewhirl/shared'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { consumeFreeUsage } from '../src/features/memes/free-usage.server.ts'
import { createAdminTestDb } from './admin-test-resources.ts'

it('enforces UTC site and network limits under concurrency and reads changes on the next submission', async () => {
  const db = createAdminTestDb()
  const a = newId()
  const b = newId()
  const keys = [
    'meme.freeDailySiteLimit',
    'meme.freeDailyNetworkLimit',
    'meme.freeGenerationEnabled',
  ]
  const rows = and(
    eq(freeGenerationUsage.day, sql`(now() at time zone 'UTC')::date`),
    inArray(freeGenerationUsage.scopeKey, ['site', `net:${a}`, `net:${b}`]),
  )
  const oldSettings = await db.select().from(setting).where(inArray(setting.key, keys))
  const oldCounters = await db.select().from(freeGenerationUsage).where(rows)
  const configure = (key: string, value: number | boolean) =>
    db
      .insert(setting)
      .values({ key, value })
      .onConflictDoUpdate({ target: setting.key, set: { value } })
  const submit = (network: string | null) => db.transaction((tx) => consumeFreeUsage(tx, network))
  try {
    await configure('meme.freeGenerationEnabled', true)
    await configure('meme.freeDailyNetworkLimit', 1)
    await configure('meme.freeDailySiteLimit', 2)
    await db.delete(freeGenerationUsage).where(rows)
    const submissions = await Promise.allSettled([submit(a), submit(a)])
    expect(submissions.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(submissions.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'FREE_LIMIT_NETWORK' },
    })
    await submit(b)
    await expect(submit(a)).rejects.toMatchObject({ code: 'FREE_LIMIT_SITE' })
    await configure('meme.freeGenerationEnabled', false)
    await expect(submit(a)).rejects.toMatchObject({ code: 'FREE_DISABLED' })
    expect(
      (await db.select().from(freeGenerationUsage).where(rows)).map((r) => r.count).sort(),
    ).toEqual([1, 1, 2])
  } finally {
    await db.delete(freeGenerationUsage).where(rows)
    if (oldCounters.length) await db.insert(freeGenerationUsage).values(oldCounters)
    await db.delete(setting).where(inArray(setting.key, keys))
    if (oldSettings.length) await db.insert(setting).values(oldSettings)
    await db.$client.end()
  }
})
