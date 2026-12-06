import type { TemplateConfig } from '@memewhirl/config'
import { CreditsError, grant, lockWorkspaceCredits } from '@memewhirl/credits'
import {
  creditGrant,
  type Database,
  dbSettingStore,
  getSetting,
  member,
  organization,
  setting,
  signupBonusIpClaim,
  user,
} from '@memewhirl/db'
import {
  AppError,
  isSignupEmailBlacklisted,
  normalizeSignupEmail,
  parseSignupBonusDomainBlacklist,
  SIGNUP_BONUS_DOMAIN_BLACKLIST_KEY,
} from '@memewhirl/shared'
import { and, count, eq, gt, isNull, or, sql } from 'drizzle-orm'

export { SIGNUP_BONUS_DOMAIN_BLACKLIST_KEY }

export type SignupBonusResult =
  | { status: 'granted'; credits: number }
  | { status: 'already_claimed' | 'unverified' | 'blacklisted' | 'disabled' | 'skipped' }

// 增长名单与删号清理共用同一规范化规则，实现放在 shared，避免 auth 反向依赖 billing。
export { normalizeSignupEmail }

export async function signupBonusAmount(
  db: Pick<Database, 'select'>,
  config: Pick<TemplateConfig['billing'], 'signupBonusCredits'>,
) {
  return (
    (await getSetting({ store: dbSettingStore(db) }, 'meme.signupBonusOverride')) ??
    config.signupBonusCredits
  )
}

/** No session/cookie email or verified flag is accepted. The database owns eligibility. */
export async function grantSignupBonus(input: {
  db: Database
  userId: string
  networkHash: string | null
  config: Pick<TemplateConfig['billing'], 'signupBonusCredits'>
}): Promise<SignupBonusResult> {
  const { db, userId, config } = input
  return db.transaction(async (tx): Promise<SignupBonusResult> => {
    const amount = await signupBonusAmount(tx, config)
    if (amount === 0) return { status: 'disabled' }
    // Same owner lock/order as account deletion: eligibility cannot race deletion.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`owner:${userId}`}, 0))`)
    const [account] = await tx.select().from(user).where(eq(user.id, userId)).for('share')
    if (!account) throw new AppError('USER_NOT_FOUND', 'Account unavailable', { status: 404 })
    const [personal] = await tx
      .select({ id: organization.id })
      .from(organization)
      .innerJoin(member, eq(member.organizationId, organization.id))
      .where(
        and(
          eq(organization.id, userId),
          eq(organization.isPersonal, true),
          isNull(organization.deletedAt),
          eq(member.userId, userId),
          eq(member.role, 'owner'),
        ),
      )
    if (!personal)
      throw new AppError('PERSONAL_WORKSPACE_REQUIRED', 'Personal workspace unavailable', {
        status: 403,
      })
    if (account.banned)
      throw new AppError('ACCOUNT_UNAVAILABLE', 'Account unavailable', { status: 403 })
    if (!account.emailVerified) return { status: 'unverified' }
    const normalized = normalizeSignupEmail(account.email)
    const [persisted] = await tx
      .select({ value: setting.value })
      .from(setting)
      .where(eq(setting.key, SIGNUP_BONUS_DOMAIN_BLACKLIST_KEY))
    const domains = persisted ? parseSignupBonusDomainBlacklist(persisted.value) : []
    if (isSignupEmailBlacklisted(account.email, domains)) return { status: 'blacklisted' }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized))
    const sourceRef = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    await lockWorkspaceCredits(tx, personal.id)
    const [claimed] = await tx
      .select({ id: creditGrant.id })
      .from(creditGrant)
      .where(
        and(
          eq(creditGrant.source, 'signup'),
          or(eq(creditGrant.sourceRef, sourceRef), eq(creditGrant.workspaceId, personal.id)),
        ),
      )
    if (claimed) return { status: 'already_claimed' }
    const networkHash = input.networkHash
    if (!networkHash) return { status: 'skipped' }
    // 同一网段在事务内串行检查滚动窗口，发放成功后才占名额。
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`signup-net:${networkHash}`}, 0))`,
    )
    const limit = await getSetting({ store: dbSettingStore(tx) }, 'meme.signupBonusPerNetwork')
    const [usage] = await tx
      .select({ count: count() })
      .from(signupBonusIpClaim)
      .where(
        and(
          eq(signupBonusIpClaim.netHash, networkHash),
          gt(signupBonusIpClaim.createdAt, sql`now() - interval '30 days'`),
        ),
      )
    if ((usage?.count ?? 0) >= limit) return { status: 'skipped' }
    try {
      await grant(
        db,
        {
          workspaceId: personal.id,
          source: 'signup',
          sourceRef,
          amount,
          paymentId: null,
          expiresAt: null,
        },
        tx,
      )
    } catch (error) {
      // The global key may have been concurrently claimed by another workspace.
      if (error instanceof CreditsError && error.code === 'SOURCE_ALREADY_GRANTED') {
        return { status: 'already_claimed' }
      }
      throw error
    }
    await tx.insert(signupBonusIpClaim).values({ netHash: networkHash, userId })
    return { status: 'granted', credits: amount }
  })
}
