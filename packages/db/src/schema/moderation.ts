import { type SQLWrapper, sql } from 'drizzle-orm'
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'
import { organization } from './tenancy.ts'

export const moderationReasons = [
  'approved',
  // 历史记录保留当时的判定，新的审核不再使用 real_person。
  'real_person',
  'public_figure',
  'intimate',
  'adult',
  'minor',
  'unsure',
  'unavailable',
] as const

export function countsTowardModerationCooldown(reason: SQLWrapper) {
  return sql`${reason} in ('public_figure', 'intimate', 'adult', 'minor', 'unsure')`
}

/** 使用 fileId 作主键；封禁后独立于文件保存决定，绝不保存图像、文件名或模型原文。 */
export const contentModerationLog = pgTable(
  'content_moderation_log',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    stage: text('stage', { enum: ['upload'] }).notNull(),
    reason: text('reason', { enum: moderationReasons }).notNull(),
    memeId: text('meme_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    replayCleanupAt: timestamp('replay_cleanup_at', { withTimezone: true }),
    replayObjectKey: text('replay_object_key'),
  },
  (t) => [
    index('moderation_user_cooldown_at_idx')
      .on(t.userId, t.createdAt)
      .where(countsTowardModerationCooldown(t.reason)),
    index('moderation_replay_cleanup_idx')
      .on(t.replayCleanupAt, t.id)
      .where(sql`${t.replayCleanupAt} is not null`),
    check(
      'moderation_reason_valid',
      sql`${t.reason} in ('approved', 'real_person', 'public_figure', 'intimate', 'adult', 'minor', 'unsure', 'unavailable')`,
    ),
  ],
)
