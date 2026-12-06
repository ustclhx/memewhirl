import { newId } from '@memewhirl/shared'
import { sql } from 'drizzle-orm'
import { boolean, check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth.ts'

export const TAKEDOWN_CATEGORIES = [
  'copyright',
  'likeness',
  'adult_or_minor',
  'humiliating',
  'other',
] as const
export const TAKEDOWN_STATUSES = ['open', 'resolved', 'rejected'] as const

export const takedownReport = pgTable(
  'takedown_report',
  {
    id: uuid('id').primaryKey().$defaultFn(newId),
    category: text('category', { enum: TAKEDOWN_CATEGORIES }).notNull(),
    targetUrl: text('target_url'),
    description: text('description'),
    contactEmail: text('contact_email').notNull(),
    declaration: boolean('declaration').notNull(),
    networkHash: text('network_hash').notNull(),
    status: text('status', { enum: TAKEDOWN_STATUSES }).notNull().default('open'),
    resolvedBy: uuid('resolved_by').references(() => user.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('takedown_report_network_time_idx').on(t.networkHash, t.createdAt),
    index('takedown_report_status_id_idx').on(t.status, t.id),
    check('takedown_report_declaration', sql`${t.declaration}`),
    check(
      'takedown_report_target',
      sql`${t.targetUrl} is not null or ${t.description} is not null`,
    ),
  ],
)
