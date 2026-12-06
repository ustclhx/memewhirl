import { AppError, newId } from '@memewhirl/shared'
import { and, count, eq, gt, sql } from 'drizzle-orm'
import type { Database } from './client.ts'
import { takedownReport } from './schema/takedown-reports.ts'

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]
type Report = Pick<
  typeof takedownReport.$inferInsert,
  'category' | 'targetUrl' | 'description' | 'contactEmail' | 'networkHash' | 'declaration'
>

// 消费者可能先于提交收到消息；两端在同一工单锁上串行，回滚的工单不会触发通知。
const lockReport = (tx: Transaction, id: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 1))`)

export async function submitTakedownReport(
  db: Database,
  report: Report,
  enqueue: (tx: Transaction, reportId: string) => Promise<void>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${report.networkHash}, 0))`)
    const [usage] = await tx
      .select({ total: count() })
      .from(takedownReport)
      .where(
        and(
          eq(takedownReport.networkHash, report.networkHash),
          gt(takedownReport.createdAt, sql`statement_timestamp() - interval '1 hour'`),
        ),
      )
    if (usage && usage.total >= 10)
      throw new AppError(
        'RATE_LIMITED',
        'Too many reports were submitted from this network in the past hour. Try again later.',
        { status: 429 },
      )
    const id = newId()
    await lockReport(tx, id)
    await tx.insert(takedownReport).values({ ...report, id, createdAt: sql`statement_timestamp()` })
    await enqueue(tx, id)
    return id
  })
}

export async function takedownReportCommitted(db: Database, id: string) {
  return db.transaction(async (tx) => {
    await lockReport(tx, id)
    const [report] = await tx
      .select({ id: takedownReport.id })
      .from(takedownReport)
      .where(eq(takedownReport.id, id))
    return Boolean(report)
  })
}
