import {
  beginMemeExecution,
  canStartFreeMeme,
  countMemeTasksAhead,
  drainMemeQueue,
  memeTaskStatus,
  resolveMemeLane,
  settleMediaTask,
  startMemeWorkflow,
} from '@memewhirl/ai'
import {
  type CreditsTransaction,
  getCreditBalance,
  grant,
  hold,
  reconcileWorkspaceCredits,
} from '@memewhirl/credits'
import {
  aiTask,
  creditHold,
  type Database,
  member,
  organization,
  payment,
  plan,
  planPrice,
  purchase,
  setting,
  user,
} from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { AppError, newId } from '@memewhirl/shared'
import { and, eq, sql } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import { runMediaTask } from '../../../plugins/media/src/jobs/media-runner.ts'
import { createAdminTestDb } from './admin-test-resources.ts'

// 各用例通过事务回滚隔离全局队列和设置，不清空已有任务。
async function fixture(run: (tx: CreditsTransaction, id: string) => Promise<void>) {
  const db = createAdminTestDb()
  const rollback = new Error('rollback queue fixture')
  try {
    await db.transaction(async (tx) => {
      const id = newId()
      await tx.insert(user).values({ id, name: 'Queue', email: `${id}@example.test` })
      await tx.insert(organization).values({ id, name: 'Queue', slug: id, isPersonal: true })
      await tx.insert(member).values({ id: newId(), userId: id, organizationId: id, role: 'owner' })
      await run(tx, id)
      throw rollback
    })
  } catch (error) {
    if (error !== rollback) throw error
  } finally {
    await db.$client.end()
  }
}

const validPayments = [
  { title: 'one valid payment', statuses: ['succeeded'], lane: 'paid' },
  { title: 'only payment fully refunded', statuses: ['refunded'], lane: 'free' },
  { title: 'only payment disputed', statuses: ['disputed'], lane: 'free' },
  { title: 'one of two payments refunded', statuses: ['refunded', 'succeeded'], lane: 'paid' },
  { title: 'partially refunded payment', statuses: ['partially_refunded'], lane: 'paid' },
] as const
it.each(validPayments)(
  '$title uses the $lane lane, independently of the hold',
  async ({ statuses, lane }) => {
    await fixture(async (tx, id) => {
      await tx
        .insert(setting)
        .values({ key: 'meme.freeLaneRule', value: 'has_valid_payment' })
        .onConflictDoUpdate({ target: setting.key, set: { value: 'has_valid_payment' } })
      await tx.insert(plan).values({
        id,
        key: id,
        name: 'Credits',
        type: 'credit_pack',
        credits: 100,
        features: DEFAULT_FREE_FEATURES,
      })
      await tx.insert(planPrice).values({
        id,
        planId: id,
        provider: 'stripe',
        providerPriceId: id,
        amount: 100,
        currency: 'USD',
      })
      for (const status of statuses) {
        const purchaseId = newId()
        await tx.insert(purchase).values({
          id: purchaseId,
          workspaceId: id,
          userId: id,
          planId: id,
          planPriceId: id,
          provider: 'stripe',
          providerOrderId: purchaseId,
          amount: 100,
          currency: 'USD',
        })
        await tx.insert(payment).values({
          workspaceId: id,
          purchaseId,
          provider: 'stripe',
          providerPaymentId: newId(),
          amount: 100,
          currency: 'USD',
          kind: 'one_time',
          status,
          refundedAmount: status === 'refunded' ? 100 : status === 'partially_refunded' ? 25 : 0,
          paidAt: new Date(),
        })
      }
      expect(await resolveMemeLane(tx, id, id, newId())).toBe(lane)
    })
  },
)

it('the alternative rule follows the reserved grant source', () =>
  fixture(async (tx, id) => {
    await tx
      .insert(setting)
      .values({ key: 'meme.freeLaneRule', value: 'no_purchased_credits_in_hold' })
      .onConflictDoUpdate({ target: setting.key, set: { value: 'no_purchased_credits_in_hold' } })
    for (const source of ['signup', 'purchase'] as const) {
      await grant(tx, { workspaceId: id, source, sourceRef: newId(), amount: 3 })
      const reservation = await hold(tx, {
        workspaceId: id,
        userId: id,
        amount: 3,
        refType: 'ai_task',
        refId: newId(),
      })
      expect(await resolveMemeLane(tx, id, id, reservation.id)).toBe(
        source === 'signup' ? 'free' : 'paid',
      )
    }
  }))

it('claims oldest first, respects occupied slots, and returns a timed-out hold in full', () =>
  fixture(async (tx, id) => {
    const db = tx as unknown as Database
    const workflow = {
      create: vi.fn(async () => ({})),
      get: vi.fn(async () => ({ status: async () => ({ status: 'running' as const }) })),
    }
    await tx
      .insert(setting)
      .values({ key: 'meme.freeConcurrency', value: 1 })
      .onConflictDoUpdate({ target: setting.key, set: { value: 1 } })
    await grant(tx, { workspaceId: id, source: 'signup', sourceRef: newId(), amount: 10 })
    const addTask = async (age: number, active = false) => {
      const taskId = newId()
      const reservation = await hold(tx, {
        workspaceId: id,
        userId: id,
        amount: 2,
        refType: 'ai_task',
        refId: taskId,
      })
      const [task] = await tx
        .insert(aiTask)
        .values({
          id: taskId,
          workspaceId: id,
          userId: id,
          memeId: 'dance',
          kind: 'video',
          modelKey: 'meme-dance',
          provider: 'mock',
          providerRequestKey: taskId,
          holdId: reservation.id,
          pricing: { mode: 'per_call', credits: 2 },
          input: {},
          priority: 'free',
          workflowInstanceId: active ? taskId : null,
          status: active ? 'running' : 'queued',
          deadlineAt: new Date(Date.now() + 60 * 60_000),
          createdAt: sql`now() - ${age} * interval '1 millisecond'`,
        })
        .returning()
      if (!task) throw new Error('Queue fixture failed')
      return task
    }
    const active = await addTask(4_000, true)
    expect(await canStartFreeMeme(tx)).toBe(false)
    const expired = await addTask(31 * 60_000)
    const first = await addTask(3_000)
    const second = await addTask(2_000)
    await drainMemeQueue(db, workflow)
    expect(workflow.create).not.toHaveBeenCalled()
    expect(await countMemeTasksAhead(db, second)).toBe(1)
    if (!expired.holdId) throw new Error('Expected a queue hold')
    const [released] = await tx.select().from(creditHold).where(eq(creditHold.id, expired.holdId))
    expect(released?.status).toBe('released')
    const [timedOut] = await tx.select().from(aiTask).where(eq(aiTask.id, expired.id))
    expect(timedOut).toMatchObject({
      status: 'failed',
      errorCode: 'MEME_QUEUE_TIMEOUT',
      creditsCharged: 0,
    })
    await settleMediaTask(tx, { taskId: active.id, workspaceId: id, outcome: 'failed' })
    await drainMemeQueue(db, workflow)
    await drainMemeQueue(db, workflow)
    expect(workflow.create.mock.calls).toEqual([[{ id: first.id, params: { taskId: first.id } }]])
    expect(await countMemeTasksAhead(db, second)).toBe(1)
    await beginMemeExecution(db, first)
    // 已选中超时快照的调度器在开始执行后才拿到任务锁。
    const inProgress = await settleMediaTask(tx, {
      taskId: first.id,
      workspaceId: id,
      outcome: 'failed',
      queueTimeoutBefore: new Date(),
    })
    expect(memeTaskStatus(inProgress)).toBe('running')
    expect(await countMemeTasksAhead(db, second)).toBe(0)
    expect(await getCreditBalance(tx, id)).toMatchObject({ available: 6, held: 4 })
  }))

it('recognizes a workflow created before its response was lost', async () => {
  const id = newId()
  const workflow = {
    create: vi.fn().mockRejectedValue(new Error('lost response')),
    get: vi.fn().mockResolvedValue({ id, status: async () => ({ status: 'running' }) }),
  }
  await startMemeWorkflow(workflow, id)
  expect(workflow.get).toHaveBeenCalledWith(id)
})

function queueTask(workspaceId: string, priority: 'free' | 'paid', claimed = false) {
  const id = newId()
  return {
    id,
    workspaceId,
    userId: workspaceId,
    kind: 'video' as const,
    provider: 'mock',
    providerRequestKey: id,
    modelKey: 'meme-dance',
    pricing: { mode: 'per_call', credits: 2 } as const,
    input: {},
    memeId: 'dance',
    priority,
    workflowInstanceId: claimed ? id : null,
    createdAt: sql`now() - interval '10 minutes'`,
    updatedAt: sql`now() - interval '5 minutes'`,
    deadlineAt: sql`now() + interval '1 hour'`,
  }
}

it.each(['drain', 'workflow'] as const)(
  'expires an engine-queued claim exactly once when %s arrives first',
  (first) =>
    fixture(async (tx, id) => {
      const db = tx as unknown as Database
      const task = queueTask(id, 'free', true)
      await grant(tx, { workspaceId: id, source: 'signup', sourceRef: newId(), amount: 20 })
      const reservation = await hold(tx, {
        workspaceId: id,
        userId: id,
        amount: 8,
        refType: 'ai_task',
        refId: task.id,
      })
      const [queued] = await tx
        .insert(aiTask)
        .values({
          ...task,
          createdAt: sql`now() - interval '31 minutes'`,
          holdId: reservation.id,
        })
        .returning()
      if (!queued) throw new Error('Missing queue fixture')
      const workflow = {
        create: vi.fn(async () => ({})),
        get: vi.fn(async () => ({ status: async () => ({ status: 'queued' }) })),
      }
      await startMemeWorkflow(workflow, task.id)
      expect.soft(memeTaskStatus(queued)).toBe('queued')
      expect(await getCreditBalance(tx, id)).toMatchObject({ available: 12, held: 8 })
      const provider = vi.fn(() => {
        throw new Error('Timed-out task reached the provider')
      })
      const step = {
        async do(_name: string, optionsOrCallback: unknown, callback?: () => Promise<unknown>) {
          return ((callback ?? optionsOrCallback) as () => Promise<unknown>)()
        },
      } as Parameters<typeof runMediaTask>[1]
      const run = () =>
        runMediaTask(task.id, step, {
          db,
          provider,
          callbackOrigin: '',
          callbackSecret: '',
          params: vi.fn(),
          persist: vi.fn(),
        })
      if (first === 'workflow') await run()
      await drainMemeQueue(db, workflow)
      await drainMemeQueue(db, workflow)
      const [expired] = await tx.select().from(aiTask).where(eq(aiTask.id, task.id))
      expect.soft(expired).toMatchObject({
        status: 'failed',
        errorCode: 'MEME_QUEUE_TIMEOUT',
        creditsCharged: 0,
        startedAt: null,
      })
      expect(await run()).toEqual({ taskId: task.id, status: 'failed' })
      expect(provider).not.toHaveBeenCalled()
      const [released] = await tx.select().from(creditHold).where(eq(creditHold.id, reservation.id))
      expect(released).toMatchObject({ status: 'released', amount: 8, capturedAmount: 0 })
      expect(await getCreditBalance(tx, id)).toMatchObject({ available: 20, held: 0 })
      expect(await reconcileWorkspaceCredits(tx, id)).toMatchObject({
        ledgerTotal: 20,
        consistent: true,
      })
      expect(workflow.create).toHaveBeenCalledTimes(1)
    }),
)

it('starts free and paid waiters within one batch even with a full batch of already-started workflows', () =>
  fixture(async (tx, id) => {
    const active = Array.from({ length: 30 }, () => ({
      ...queueTask(id, 'paid', true),
      createdAt: sql`now() - interval '35 minutes'`,
      startedAt: sql`now() - interval '34 minutes'`,
    }))
    const paid = Array.from({ length: 30 }, () => queueTask(id, 'paid'))
    const free = queueTask(id, 'free')
    await tx.insert(aiTask).values([...active, ...paid, free])
    const workflow = {
      create: vi.fn(async (_input: { id: string }) => ({})),
      get: vi.fn(async () => ({ status: async () => ({ status: 'running' as const }) })),
    }
    const { guard } = await drainMemeQueue(tx as unknown as Database, workflow)
    const started = workflow.create.mock.calls.map(([task]) => task.id)
    expect(started).toHaveLength(25)
    expect(new Set(started)).toEqual(
      new Set([free.id, ...paid.slice(0, 24).map((task) => task.id)]),
    )
    expect(guard).toMatchObject({ processed: 25, capReached: true })
  }))

it('releases a terminated free workflow and starts its oldest waiter on the same wakeup', () =>
  fixture(async (tx, id) => {
    await tx
      .insert(setting)
      .values({ key: 'meme.freeConcurrency', value: 2 })
      .onConflictDoUpdate({ target: setting.key, set: { value: 2 } })
    const stopped = queueTask(id, 'free', true)
    const live = queueTask(id, 'free', true)
    const first = queueTask(id, 'free')
    const second = queueTask(id, 'free')
    await grant(tx, { workspaceId: id, source: 'signup', sourceRef: newId(), amount: 2 })
    const reservation = await hold(tx, {
      workspaceId: id,
      userId: id,
      amount: 2,
      refType: 'ai_task',
      refId: stopped.id,
    })
    await tx.insert(aiTask).values([
      {
        ...stopped,
        status: 'running',
        output: { submissionAttempted: true },
        holdId: reservation.id,
      },
      { ...live, status: 'queued', output: { submissionAttempted: true } },
      first,
      second,
    ])
    const db = tx as unknown as Database
    const workflow = {
      create: vi.fn(async (_input: { id: string }) => ({})),
      get: vi.fn(async (workflowId: string) => ({
        status: async (): Promise<{ status: string }> => {
          if (workflowId !== stopped.id) return { status: 'waiting' }
          // 在第一次对账已领取、尚未拿到引擎答复时交错执行第二次唤醒。
          await drainMemeQueue(db, workflow)
          return { status: 'terminated' }
        },
      })),
    }
    await drainMemeQueue(tx as unknown as Database, workflow)
    await drainMemeQueue(tx as unknown as Database, workflow)
    expect(workflow.get).toHaveBeenCalledTimes(2)
    expect(workflow.get).toHaveBeenCalledWith(stopped.id)
    expect(workflow.get).toHaveBeenCalledWith(live.id)
    expect(workflow.create.mock.calls).toEqual([[{ id: first.id, params: { taskId: first.id } }]])
    const [task] = await tx.select().from(aiTask).where(eq(aiTask.id, stopped.id))
    const [released] = await tx.select().from(creditHold).where(eq(creditHold.id, reservation.id))
    expect(task).toMatchObject({ status: 'failed', creditsCharged: 0 })
    expect(released?.status).toBe('released')
  }))

it('releases a paid running claim whose workflow failed before any provider job or submission mark', () =>
  fixture(async (tx, id) => {
    // 执行器取得执行权即置 running；服务商明确拒绝后清除提交标记，工作流在结算前失败
    const stopped = { ...queueTask(id, 'paid', true), startedAt: sql`now() - interval '6 minutes'` }
    const live = { ...queueTask(id, 'paid', true), startedAt: sql`now() - interval '6 minutes'` }
    await grant(tx, { workspaceId: id, source: 'signup', sourceRef: newId(), amount: 4 })
    const holds = []
    for (const task of [stopped, live])
      holds.push(
        await hold(tx, {
          workspaceId: id,
          userId: id,
          amount: 2,
          refType: 'ai_task',
          refId: task.id,
        }),
      )
    await tx.insert(aiTask).values([
      { ...stopped, status: 'running', holdId: holds[0]?.id },
      { ...live, status: 'running', holdId: holds[1]?.id },
    ])
    const workflow = {
      create: vi.fn(async (_input: { id: string }) => ({})),
      get: vi.fn(async (workflowId: string) => ({
        status: async () => ({ status: workflowId === stopped.id ? 'failed' : 'running' }),
      })),
    }
    await drainMemeQueue(tx as unknown as Database, workflow)
    expect(workflow.get).toHaveBeenCalledWith(stopped.id)
    expect(workflow.get).toHaveBeenCalledWith(live.id)
    expect(workflow.create).not.toHaveBeenCalled()
    const [failed] = await tx.select().from(aiTask).where(eq(aiTask.id, stopped.id))
    const [running] = await tx.select().from(aiTask).where(eq(aiTask.id, live.id))
    expect(failed).toMatchObject({ status: 'failed', creditsCharged: 0 })
    expect(running).toMatchObject({ status: 'running' })
    const reservations = await tx.select().from(creditHold).where(eq(creditHold.workspaceId, id))
    expect(Object.fromEntries(reservations.map((row) => [row.id, row.status]))).toEqual({
      [holds[0]?.id ?? '']: 'released',
      [holds[1]?.id ?? '']: 'held',
    })
  }))

it('retries only a confirmed missing, unsubmitted claim while preserving an unreachable workflow', () =>
  fixture(async (tx, id) => {
    const missing = queueTask(id, 'paid', true)
    const unknown = queueTask(id, 'paid', true)
    const free = queueTask(id, 'free')
    await tx.insert(aiTask).values([missing, unknown, free])
    const workflow = {
      create: vi.fn(async (_input: { id: string }) => ({})),
      get: vi.fn(async (workflowId: string) => {
        if (workflowId === missing.id)
          throw new AppError('WORKFLOW_NOT_FOUND', 'Not found', { status: 404 })
        throw new Error('Engine unavailable')
      }),
    }
    await expect(drainMemeQueue(tx as unknown as Database, workflow)).rejects.toThrow()
    expect(new Set(workflow.create.mock.calls.map(([task]) => task.id))).toEqual(
      new Set([missing.id, free.id]),
    )
    const [preserved] = await tx.select().from(aiTask).where(eq(aiTask.id, unknown.id))
    expect(preserved).toMatchObject({ status: 'queued', workflowInstanceId: unknown.id })
  }))

it('keeps a recovery and a start in each lane available during an expired paid backlog', () =>
  fixture(async (tx, id) => {
    await tx
      .insert(setting)
      .values({ key: 'meme.freeConcurrency', value: 1 })
      .onConflictDoUpdate({ target: setting.key, set: { value: 1 } })
    const expired = Array.from({ length: 30 }, () => ({
      ...queueTask(id, 'paid'),
      createdAt: sql`now() - interval '32 minutes'`,
    }))
    const live = queueTask(id, 'paid', true)
    const stuck = queueTask(id, 'free', true)
    const free = queueTask(id, 'free')
    const paid = queueTask(id, 'paid')
    await tx.insert(aiTask).values([...expired, live, { ...stuck, status: 'running' }, free, paid])
    const workflow = {
      create: vi.fn(async (_input: { id: string }) => ({})),
      get: vi.fn(async (workflowId: string) => ({
        status: async () => ({
          status: workflowId === stuck.id ? 'failed' : 'running',
        }),
      })),
    }
    const { guard } = await drainMemeQueue(tx as unknown as Database, workflow)
    expect(new Set(workflow.create.mock.calls.map(([task]) => task.id))).toEqual(
      new Set([free.id, paid.id]),
    )
    expect(guard).toMatchObject({ processed: 25, capReached: true })
    const failed = await tx
      .select({ id: aiTask.id })
      .from(aiTask)
      .where(and(eq(aiTask.workspaceId, id), eq(aiTask.status, 'failed')))
    expect(new Set(failed.map((task) => task.id))).toEqual(
      new Set([stuck.id, ...expired.slice(0, 22).map((task) => task.id)]),
    )
  }))
