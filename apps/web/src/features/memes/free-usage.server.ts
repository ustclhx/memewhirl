import { dbSettingStore, freeGenerationUsage, getSetting } from '@memewhirl/db'
import type { DatabaseTransaction } from '@memewhirl/platform'
import { AppError } from '@memewhirl/shared'
import { lt, sql } from 'drizzle-orm'

/** 与免费任务和预扣共用提交事务，第二道闸被拒时同时回滚全站计数。 */
export async function consumeFreeUsage(tx: DatabaseTransaction, networkHash: string | null) {
  const settings = { store: dbSettingStore(tx) }
  const [enabled, siteLimit, networkLimit] = await Promise.all([
    getSetting(settings, 'meme.freeGenerationEnabled'),
    getSetting(settings, 'meme.freeDailySiteLimit'),
    getSetting(settings, 'meme.freeDailyNetworkLimit'),
  ])
  if (!enabled)
    throw new AppError('FREE_DISABLED', 'Free generation is turned off.', { status: 403 })
  const networkError = new AppError(
    'FREE_LIMIT_NETWORK',
    'We could not verify your network, or it has reached its daily free limit. The count resets at midnight UTC.',
    {
      status: 429,
    },
  )
  if (!networkHash) throw networkError

  async function consume(scopeKey: string, limit: number) {
    if (limit === 0) return false
    const [row] = await tx
      .insert(freeGenerationUsage)
      .values({ day: sql`(now() at time zone 'UTC')::date`, scopeKey, count: 1 })
      .onConflictDoUpdate({
        target: [freeGenerationUsage.day, freeGenerationUsage.scopeKey],
        set: { count: sql`${freeGenerationUsage.count} + 1` },
        setWhere: lt(freeGenerationUsage.count, limit),
      })
      .returning({ count: freeGenerationUsage.count })
    return row !== undefined
  }
  if (!(await consume('site', siteLimit)))
    throw new AppError(
      'FREE_LIMIT_SITE',
      'The site has reached its free generation limit for today. The daily count resets at midnight UTC.',
      { status: 429 },
    )
  if (!(await consume(`net:${networkHash}`, networkLimit))) throw networkError
}
