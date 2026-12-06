import {
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'

export const freeGenerationUsage = pgTable(
  'free_generation_usage',
  {
    day: date('day').notNull(),
    scopeKey: text('scope_key').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.scopeKey] })],
)

export const signupBonusIpClaim = pgTable(
  'signup_bonus_ip_claim',
  {
    // 删号后仍要计入网段额度，避免通过删号注册重复领取。
    userId: uuid('user_id').primaryKey(),
    netHash: text('net_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('signup_bonus_ip_claim_net_time_idx').on(t.netHash, t.createdAt)],
)
