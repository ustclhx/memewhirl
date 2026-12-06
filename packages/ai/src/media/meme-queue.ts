// biome-ignore-all lint/plugin: 跨空间的队列只用于调度；对任务的写入限定其所属空间。
import type { CreditsTransaction } from '@memewhirl/credits'
import {
  type AiTask,
  aiTask,
  creditGrant,
  creditHoldAllocation,
  type Database,
  dbSettingStore,
  getSetting,
  notFound,
  payment,
  probeBulkJob,
  purchase,
  scoped,
} from '@memewhirl/db'
import { AppError, type MemeQueueActivityStore } from '@memewhirl/shared'
import {
  BULK_JOB_TIME_FLOOR,
  bulkJobOutcome,
  bulkJobSkipped,
  checkBulkJobTime,
  cutoffBefore,
} from '@memewhirl/shared/bulk-job'
import { log } from '@memewhirl/shared/log'
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { settleMediaTask } from './tasks.ts'

const WORKFLOW_RECHECK_MS = 60_000
const QUEUE_TIMEOUT_MS = 30 * 60_000
export const MEME_DRAIN_CAP = 25
export const MEME_DRAIN_EVENT = 'meme.queue.drain'

export async function resolveMemeLane(
  tx: CreditsTransaction,
  workspaceId: string,
  userId: string,
  holdId: string,
): Promise<AiTask['priority']> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`meme.buyer:${userId}`},0))`)
  const rule = await getSetting({ store: dbSettingStore(tx) }, 'meme.freeLaneRule')
  const rows =
    rule === 'no_purchased_credits_in_hold'
      ? await tx
          .select({ id: creditGrant.id })
          .from(creditHoldAllocation)
          .innerJoin(creditGrant, eq(creditGrant.id, creditHoldAllocation.grantId))
          .where(
            and(
              eq(creditHoldAllocation.holdId, holdId),
              eq(creditGrant.workspaceId, workspaceId),
              eq(creditGrant.source, 'purchase'),
            ),
          )
          .limit(1)
      : await tx
          .select({ id: payment.id })
          .from(purchase)
          .innerJoin(
            payment,
            and(eq(payment.purchaseId, purchase.id), eq(payment.workspaceId, purchase.workspaceId)),
          )
          .where(
            and(
              eq(purchase.userId, userId),
              eq(payment.kind, 'one_time'),
              inArray(payment.status, ['succeeded', 'partially_refunded']),
              lt(payment.refundedAmount, payment.amount),
            ),
          )
          .limit(1)
  return rows.length ? 'paid' : 'free'
}

// 旧工作流可能已提交给服务商，尚未写回 startedAt。
const unsubmitted = and(
  eq(aiTask.status, 'queued'),
  isNull(aiTask.providerJobId),
  sql`coalesce(${aiTask.output}->>'submissionAttempted', 'false') <> 'true'`,
)
const unstarted = and(unsubmitted, isNull(aiTask.startedAt))
const freeWaiting = and(unstarted, eq(aiTask.priority, 'free'))

export function memeTaskStatus(
  task: Pick<AiTask, 'status' | 'startedAt' | 'providerJobId' | 'output'>,
) {
  return task.status === 'queued' &&
    (task.startedAt || task.providerJobId || task.output?.submissionAttempted)
    ? 'running'
    : task.status
}

export async function countMemeTasksAhead(db: Database, task: AiTask): Promise<number | null> {
  if (task.priority !== 'free' || memeTaskStatus(task) !== 'queued') return null
  // PostgreSQL 的时间戳精确到微秒；直接引用原行，避免 JS Date 截断影响同毫秒内排序。
  const [row] = await db
    .select({ value: count() })
    .from(aiTask)
    .where(
      and(
        freeWaiting,
        sql`(${aiTask.createdAt}, ${aiTask.id}) < (select created_at, id from ai_task where id = ${task.id})`,
      ),
    )
  return row?.value ?? 0
}

async function lockLane(tx: CreditsTransaction) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('meme.free.queue', 0))`)
}

async function freeSlots(tx: CreditsTransaction) {
  const cap = await getSetting({ store: dbSettingStore(tx) }, 'meme.freeConcurrency')
  const [row] = await tx
    .select({ used: count() })
    .from(aiTask)
    .where(
      and(
        eq(aiTask.priority, 'free'),
        inArray(aiTask.status, ['queued', 'running']),
        isNotNull(aiTask.workflowInstanceId),
      ),
    )
  return Math.max(0, cap - (row?.used ?? 0))
}

/** 与消费者共用槽位锁；已有等候者先于本次提交。调用时新任务尚未标记为 free。 */
export async function canStartFreeMeme(tx: CreditsTransaction) {
  await lockLane(tx)
  if (!(await freeSlots(tx))) return false
  const [older] = await tx
    .select({ id: aiTask.id })
    .from(aiTask)
    .where(and(freeWaiting, isNull(aiTask.workflowInstanceId)))
    .limit(1)
  return !older
}

export interface MemeWorkflow {
  create(input: { id: string; params: { taskId: string } }): Promise<unknown>
  get(id: string): Promise<{ status(): Promise<{ status: string }> }>
}

export async function startMemeWorkflow(workflow: MemeWorkflow, id: string) {
  try {
    await workflow.create({ id, params: { taskId: id } })
  } catch (error) {
    // create 的回包可能丢失；两个引擎的 get 均会确认实例存在，相同 ID 绝不新建另一作业。
    try {
      await workflow.get(id)
    } catch {
      throw error
    }
  }
}

async function memeWorkflowStatus(workflow: MemeWorkflow, id: string) {
  try {
    const instance = await workflow.get(id)
    return (await instance.status()).status
  } catch (error) {
    if (error instanceof AppError && error.code === 'WORKFLOW_NOT_FOUND') return 'missing'
    throw error
  }
}

function timeoutMeme(db: Database, task: AiTask, cutoff: Date) {
  return settleMediaTask(db, {
    workspaceId: task.workspaceId,
    taskId: task.id,
    outcome: 'failed',
    queueTimeoutBefore: cutoff,
    error: {
      code: 'MEME_QUEUE_TIMEOUT',
      message:
        'Generation did not start within 30 minutes. Any reserved credits were released. Free attempts still count toward the daily limit.',
    },
  })
}

/** 在工作流实际获得执行时间时登记。超时结算另按空间、积分、任务的锁顺序重新核对。 */
export async function beginMemeExecution(db: Database, target: Pick<AiTask, 'workspaceId' | 'id'>) {
  const expired = await db.transaction(async (tx) => {
    const tenant = scoped(tx, target.workspaceId)
    const [task] = await tenant.select(aiTask, { where: eq(aiTask.id, target.id) }).for('update')
    if (!task) throw notFound()
    if (memeTaskStatus(task) !== 'queued') return null
    // 取得行锁之后再读取数据库时钟，等待锁的时间也计入排队。
    const [clock] = await tx.execute<{ now: string | Date }>(sql`select clock_timestamp() as now`)
    if (!clock) throw new Error('Missing database time')
    const now = new Date(clock.now)
    const cutoff = cutoffBefore(now, QUEUE_TIMEOUT_MS)
    if (task.createdAt <= cutoff) return { task, cutoff }
    await tenant.updateById(aiTask, task.id, { startedAt: now, updatedAt: now })
    return null
  })
  if (!expired) return false
  const result = await timeoutMeme(db, expired.task, expired.cutoff)
  return result.errorCode === 'MEME_QUEUE_TIMEOUT'
}

export async function drainMemeQueue(db: Database, workflow: MemeWorkflow) {
  const { dbNow: now, outOfRange } = await probeBulkJob(
    db,
    sql`select count(*) from ai_task
      where meme_id is not null and (status = 'queued' or (priority = 'free' and status = 'running'))
      and (created_at < ${BULK_JOB_TIME_FLOOR.toISOString()}::timestamptz or created_at > now()
        or (workflow_instance_id is not null and
          (updated_at < ${BULK_JOB_TIME_FLOOR.toISOString()}::timestamptz or updated_at > now())))`,
  )
  const cutoff = cutoffBefore(now, QUEUE_TIMEOUT_MS)
  const recheck = cutoffBefore(now, WORKFLOW_RECHECK_MS)
  const time = checkBulkJobTime({
    appNow: new Date(),
    dbNow: now,
    cutoffs: [
      { at: cutoff, minRetentionMs: QUEUE_TIMEOUT_MS },
      { at: recheck, minRetentionMs: WORKFLOW_RECHECK_MS },
    ],
  })
  if (!time.ok) return { guard: bulkJobSkipped(time.reason) }
  const inRange = and(
    isNotNull(aiTask.memeId),
    gte(aiTask.createdAt, BULK_JOB_TIME_FLOOR),
    lte(aiTask.createdAt, now),
  )
  const unclaimed = and(unstarted, isNull(aiTask.workflowInstanceId), inRange)
  // 超时积压时，给已领取任务的一次对账和付费、免费各一次新启动留出预算。
  const expiryLimit = MEME_DRAIN_CAP - 3
  const expired = await db
    .select()
    .from(aiTask)
    .where(and(inRange, unstarted, lte(aiTask.createdAt, cutoff)))
    .orderBy(asc(aiTask.createdAt), asc(aiTask.id))
    .limit(expiryLimit)
  for (const task of expired) await timeoutMeme(db, task, cutoff)

  let processed = expired.length
  const errors: unknown[] = []
  const recheckLimit = MEME_DRAIN_CAP - processed - 2
  const needsRecheck = and(
    inRange,
    isNotNull(aiTask.workflowInstanceId),
    or(
      unsubmitted,
      and(eq(aiTask.priority, 'free'), inArray(aiTask.status, ['queued', 'running'])),
    ),
    gte(aiTask.updatedAt, BULK_JOB_TIME_FLOOR),
    lte(aiTask.updatedAt, recheck),
  )
  const stale = await db.transaction(async (tx) => {
    // 至少核对一个占槽的免费实例，其余按最久未更新优先。续租后同一行不会被后一次查询选中。
    const lease = async (where: ReturnType<typeof and>, limit: number) => {
      const rows = await tx
        .select()
        .from(aiTask)
        .where(where)
        .orderBy(asc(aiTask.updatedAt), asc(aiTask.id))
        .limit(limit)
        .for('update', { skipLocked: true })
      for (const task of rows)
        await scoped(tx, task.workspaceId).updateById(aiTask, task.id, { updatedAt: now })
      return rows
    }
    const free = await lease(and(needsRecheck, eq(aiTask.priority, 'free')), 1)
    return [...free, ...(await lease(needsRecheck, recheckLimit - free.length))]
  })
  const states = await Promise.allSettled(
    stale.map(async (task) => ({
      task,
      status: await memeWorkflowStatus(workflow, task.workflowInstanceId ?? task.id),
    })),
  )
  for (const state of states) {
    if (state.status === 'rejected') {
      errors.push(state.reason)
      continue
    }
    const { task, status } = state.value
    try {
      if (status === 'missing' && memeTaskStatus(task) === 'queued') {
        processed++
        if (task.createdAt <= cutoff) await timeoutMeme(db, task, cutoff)
        else await startMemeWorkflow(workflow, task.id)
      } else if (['completed', 'failed', 'terminated', 'missing'].includes(status)) {
        processed++
        await settleMediaTask(db, {
          workspaceId: task.workspaceId,
          taskId: task.id,
          outcome: 'failed',
          error: {
            code: 'MEDIA_WORKFLOW_ENDED',
            message:
              'Generation stopped before finishing. Any reserved credits were released. Free attempts still count toward the daily limit.',
          },
        })
      }
    } catch (error) {
      errors.push(error)
    }
  }
  const claimed = await db.transaction(async (tx) => {
    await lockLane(tx)
    const slots = await freeSlots(tx)
    const candidates = (lane: AiTask['priority'], limit: number) =>
      tx
        .select()
        .from(aiTask)
        .where(
          and(
            unclaimed,
            eq(aiTask.priority, lane),
            sql`${aiTask.createdAt} > ${cutoff.toISOString()}::timestamptz`,
          ),
        )
        .orderBy(asc(aiTask.createdAt), asc(aiTask.id))
        .limit(limit)
        .for('update', { skipLocked: true })
    const remaining = MEME_DRAIN_CAP - processed
    const free = await candidates('free', Math.min(slots, remaining))
    const paid = await candidates('paid', remaining - (free.length ? 1 : 0))
    const tasks = [...paid, ...free.slice(0, remaining - paid.length)]
    for (const task of tasks)
      await scoped(tx, task.workspaceId).updateById(aiTask, task.id, {
        workflowInstanceId: task.id,
        updatedAt: now,
      })
    return tasks
  })
  const starts = await Promise.allSettled(
    claimed.map((task) => startMemeWorkflow(workflow, task.id)),
  )
  for (const result of starts) if (result.status === 'rejected') errors.push(result.reason)
  if (errors.length)
    throw new AggregateError(errors, 'Meme workflows could not be reconciled or started')
  return {
    guard: bulkJobOutcome({
      processed: processed + claimed.length,
      cap: MEME_DRAIN_CAP,
      capReached:
        processed + claimed.length === MEME_DRAIN_CAP ||
        expired.length === expiryLimit ||
        stale.length === recheckLimit,
      outOfRange,
    }),
  }
}

export async function wakeMemeQueue(queue?: { send(event: { type: string }): Promise<unknown> }) {
  try {
    await queue?.send({ type: MEME_DRAIN_EVENT })
  } catch {
    log.warn('meme.queue.wakeup_failed')
  }
}

async function queueHasWork(tx: CreditsTransaction, exceptId?: string) {
  const [row] = await tx
    .select({ id: aiTask.id })
    .from(aiTask)
    .where(
      and(
        isNotNull(aiTask.memeId),
        or(
          eq(aiTask.status, 'queued'),
          and(eq(aiTask.priority, 'free'), eq(aiTask.status, 'running')),
        ),
        exceptId ? sql`${aiTask.id} <> ${exceptId}` : undefined,
      ),
    )
    .limit(1)
  return Boolean(row)
}

async function activityTokens(store: MemeQueueActivityStore) {
  const [latest, idle] = await Promise.all([store.get('latest'), store.get('idle')])
  return { latest, confirmedIdle: Boolean(latest && latest === idle) }
}

/** 与空队列确认共用事务锁。空转忙时总换代，即使前一次“确认空”写入迟到也不能覆盖这次提交。 */
export async function recordMemeQueueActivity(
  tx: CreditsTransaction,
  store: MemeQueueActivityStore,
  taskId: string,
) {
  await lockLane(tx)
  const hasOtherWork = await queueHasWork(tx, taskId)
  try {
    if (hasOtherWork) {
      const tokens = await activityTokens(store)
      // 队列一直非空时复用在途信号，避免并发提交频繁覆盖同一对象。
      if (tokens.latest && !tokens.confirmedIdle) return
    }
    await store.put('latest', taskId)
  } catch {
    log.warn('meme.queue.activity_unavailable')
    throw new AppError('MEME_QUEUE_ACTIVITY_UNAVAILABLE', 'Queue activity unavailable', {
      status: 503,
      expose: false,
    })
  }
}

/** 只有数据库核实过的同一代空队列才能跳过本分钟。信号读取失败或缺失立即查库。 */
export async function isMemeQueueIdle(store: MemeQueueActivityStore) {
  try {
    return (await activityTokens(store)).confirmedIdle
  } catch {
    log.warn('meme.queue.activity_read_failed')
    return false
  }
}

export async function reconcileMemeQueueActivity(db: Database, store: MemeQueueActivityStore) {
  return db.transaction(async (tx) => {
    await lockLane(tx)
    const hasWork = await queueHasWork(tx)
    try {
      const { latest, confirmedIdle } = await activityTokens(store)
      if (hasWork) {
        if (!latest || confirmedIdle) await store.put('latest', crypto.randomUUID())
      } else if (!confirmedIdle) {
        const generation = latest || crypto.randomUUID()
        if (!latest) await store.put('latest', generation)
        await store.put('idle', generation)
      }
    } catch {
      // 本轮依然依据数据库派工；无法确认空闲时下一分钟继续检查。
      log.warn('meme.queue.activity_reconcile_failed')
    }
    return hasWork
  })
}
