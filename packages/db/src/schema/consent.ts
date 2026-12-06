import { and, eq } from 'drizzle-orm'
import { pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'

export const userConsent = pgTable(
  'user_consent',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    version: text('version').notNull(),
    // 历史账号条款记录没有文件；上传原图到期清除后仍保留确认时间。
    fileId: uuid('file_id'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('user_consent_user_version_file_key')
      .on(t.userId, t.version, t.fileId)
      .nullsNotDistinct(),
  ],
)

export function memePhotoConsentFor(userId: string, fileId: string, version: string) {
  return and(
    eq(userConsent.userId, userId),
    eq(userConsent.version, version),
    eq(userConsent.fileId, fileId),
  )
}
