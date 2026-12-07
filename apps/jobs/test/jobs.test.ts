import {
  createExecutionContext,
  createMessageBatch,
  createScheduledController,
  getQueueResult,
  introspectWorkflowInstance,
} from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { createStripeProvider, type PaymentProvider } from '@memewhirl/billing'
import {
  aiTask,
  createDb,
  creditGrant,
  member,
  organization,
  plan,
  planPrice,
  readLastCronAt,
  user,
} from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { createCloudflareWorkflow } from '@memewhirl/platform/cloudflare'
import { MEDIA_DONE_EVENT, newId } from '@memewhirl/shared'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import templateConfig from '../../../template.config.ts'
import { handleBillingWebhook } from '../../web/src/features/billing/webhook-http.ts'
import { HEARTBEAT_CRON } from '../src/cron/heartbeat.ts'
import worker from '../src/index.ts'

const mediaTest = it.runIf(Boolean(templateConfig.plugins.media))

describe('apps/jobs', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('心跳 Cron 把运行时间写入 jobs.lastCronAt', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const before = Date.now()
    const controller = createScheduledController({
      scheduledTime: new Date(),
      cron: HEARTBEAT_CRON,
    })
    await worker.scheduled(controller, env)

    const lastCronAt = await readLastCronAt(createDb(env.HYPERDRIVE))
    expect(lastCronAt).not.toBeNull()
    expect(Date.parse(lastCronAt ?? '')).toBeGreaterThanOrEqual(before - 1_000)
    expect(log.mock.calls.flat().join(' ')).toContain('cron.heartbeat')
  })

  it('未知的 Cron 表达式报错', async () => {
    const controller = createScheduledController({ cron: '0 0 * * *' })
    await expect(worker.scheduled(controller, env)).rejects.toThrow('Unknown cron')
  })

  it('Cloudflare 入口传递调度 profile 并拒绝未知值', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const controller = createScheduledController({ cron: HEARTBEAT_CRON })
    await expect(worker.scheduled(controller, { ...env, CRON_PROFILE: 'unknown' })).rejects.toThrow(
      'Unknown cron profile',
    )
    expect(error.mock.calls.flat().join(' ')).toContain('cron.unknown_profile')
  })

  it('缺少必需绑定时拒绝处理事件，错误只含变量名', async () => {
    const controller = createScheduledController({ cron: HEARTBEAT_CRON })
    const broken = { ...env, HYPERDRIVE: undefined } as unknown as Cloudflare.Env
    const error = await worker.scheduled(controller, broken).then(
      () => null,
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Invalid environment: missing HYPERDRIVE')
  })

  mediaTest('AiMediaWorkflow 跨绑定等待媒体事件，并读取落库回调进入转存与结算步骤', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const id = crypto.randomUUID()
    const instance = await introspectWorkflowInstance(env.AI_MEDIA_WORKFLOW, id)
    const db = createDb(env.HYPERDRIVE)
    await db
      .insert(user)
      .values({ id, name: 'Workflow', email: `${id}@workflow-smoke.example.test` })
    await db.insert(organization).values({ id, name: 'Workflow', slug: id })
    await db.insert(aiTask).values({
      id,
      workspaceId: id,
      userId: id,
      kind: 'image',
      modelKey: 'fixture',
      provider: 'fal',
      providerRequestKey: id,
      input: {
        params: {},
        providerModelId: 'fal-ai/fixture',
        unitsLimit: 1,
        fileParams: [],
        storageBytes: 1000,
      },
      pricing: { mode: 'per_call', credits: 1 },
      deadlineAt: new Date(Date.now() + 7200000),
    })
    const result = {
      outputs: [{ url: 'https://v3.fal.media/files/fixture.png', mime: 'image/png' }],
    }
    try {
      await instance.modify(async (m) => {
        await m.mockStepResult(
          { name: 'submit' },
          { jobId: 'fixture-job', sync: null, stopped: false },
        )
        await m.mockEvent({ type: MEDIA_DONE_EVENT, payload: { taskId: id } })
        await m.mockStepResult({ name: 'recheck-callback' }, { jobId: 'fixture-job', result })
        await m.mockStepResult({ name: 'persist' }, [{ id, mime: 'image/png', size: 8 }])
        await m.mockStepResult({ name: 'settle-and-notify' }, 'succeeded')
      })

      await env.AI_MEDIA_WORKFLOW.create({ id, params: { taskId: id } })

      expect(await instance.waitForStepResult({ name: 'submit' })).toEqual({
        jobId: 'fixture-job',
        sync: null,
        stopped: false,
      })
      await instance.waitForStatus('complete')
      expect(await instance.getOutput()).toEqual({
        taskId: id,
        status: 'succeeded',
      })
    } finally {
      await instance.dispose()
      await db.$client`delete from ai_task where id=${id}`
      await db.$client`delete from organization where id=${id}`
      await db.$client`delete from "user" where id=${id}`
    }
  })

  mediaTest(
    '取消读到 running 后实例已自行结束：真实绑定 terminate 抛错，中立适配视为已终止',
    async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const id = crypto.randomUUID()
      const instance = await introspectWorkflowInstance(env.AI_MEDIA_WORKFLOW, id)
      const db = createDb(env.HYPERDRIVE)
      await db
        .insert(user)
        .values({ id, name: 'Cancel', email: `${id}@workflow-cancel.example.test` })
      await db.insert(organization).values({ id, name: 'Cancel', slug: id })
      // 与 staging 一致：HTTP 取消先落库，Workflow 的 submit 自检到终态后正常结束
      await db.insert(aiTask).values({
        id,
        workspaceId: id,
        userId: id,
        kind: 'video',
        modelKey: 'fixture',
        provider: 'fal',
        providerRequestKey: id,
        status: 'canceled',
        input: {
          params: {},
          providerModelId: 'fal-ai/fixture',
          unitsLimit: 1,
          fileParams: [],
          storageBytes: 1000,
        },
        pricing: { mode: 'per_call', credits: 1 },
        deadlineAt: new Date(Date.now() + 7200000),
      })
      try {
        await instance.modify(async (m) => {
          await m.mockStepResult({ name: 'submit' }, { jobId: '', sync: null, stopped: true })
        })
        await env.AI_MEDIA_WORKFLOW.create({ id, params: { taskId: id } })
        const handle = await createCloudflareWorkflow(env.AI_MEDIA_WORKFLOW).get(id)
        await instance.waitForStatus('complete')
        const raw = await env.AI_MEDIA_WORKFLOW.get(id)
        await expect(raw.terminate()).rejects.toThrow('instance.cannot_terminate')
        await expect(handle.terminate()).resolves.toBeUndefined()
        expect((await handle.status()).status).toBe('completed')
      } finally {
        await instance.dispose()
        await db.$client`delete from ai_task where id=${id}`
        await db.$client`delete from organization where id=${id}`
        await db.$client`delete from "user" where id=${id}`
      }
    },
  )
})

it('heartbeat retries committed deletion invalidation using the shared CACHE binding', async () => {
  const db = createDb(env.HYPERDRIVE)
  const id = crypto.randomUUID()
  const key = `revoked-${id}`
  vi.spyOn(console, 'log').mockImplementation(() => {})
  await env.CACHE.put(`auth:${key}`, 'stale-session')
  await db.$client`insert into verification (id,identifier,value,expires_at,created_at,updated_at)
    values (${id},${`deletion-cleanup:${id}`},${JSON.stringify([key])},now()+interval '1 hour',now(),now())`
  try {
    await worker.scheduled(createScheduledController({ cron: HEARTBEAT_CRON }), env)
    expect(await env.CACHE.get(`auth:${key}`)).toBeNull()
    expect(
      await db.query.verification.findFirst({ where: (v, { eq }) => eq(v.id, id) }),
    ).toBeUndefined()
  } finally {
    await env.CACHE.delete(`auth:${key}`)
    await db.$client`delete from verification where id=${id}`
  }
})

mediaTest('购买积分入账后，实际唤醒消息经 jobs 消费，启动买家等候中的生成工作流', async () => {
  const db = createDb(env.HYPERDRIVE)
  const sql = db.$client
  const buyer = newId()
  const taskId = newId()
  const priceId = newId()
  const planId = newId()
  const eventId = newId()
  const orderId = newId()
  const instance = await introspectWorkflowInstance(env.AI_MEDIA_WORKFLOW, taskId)
  const metadata = { workspaceId: buyer, userId: buyer, planPriceId: priceId }
  const now = new Date()
  const order = {
    providerOrderId: orderId,
    providerCustomerId: null,
    providerPriceId: priceId,
    amount: 499,
    currency: 'USD',
    metadata,
    raw: {},
  }
  // 仅在支付服务商边界提供已验签的收据；入账、发消息和领取任务走生产入口。
  const provider: PaymentProvider = {
    ...createStripeProvider({
      secretKey: 'sk_test_fixture',
      webhookSecret: 'whsec_fixture',
      fetch: async () => {
        throw new Error('Unexpected payment provider request')
      },
    }),
    getOrder: async () => ({ ...order, status: 'paid' }),
    verifyWebhook: async () => ({
      providerEventId: eventId,
      type: 'checkout.session.completed',
      events: [
        {
          type: 'payment.succeeded',
          provider: 'stripe',
          raw: {},
          occurredAt: now,
          payment: {
            ...order,
            kind: 'one_time',
            providerPaymentId: eventId,
            period: null,
            paidAt: now,
            refundedAmount: null,
            status: 'succeeded',
          },
        },
      ],
    }),
  }
  try {
    await db.insert(user).values({ id: buyer, name: 'Buyer', email: `${buyer}@example.test` })
    await db
      .insert(organization)
      .values({ id: buyer, name: 'Buyer', slug: buyer, isPersonal: true })
    await db
      .insert(member)
      .values({ id: newId(), userId: buyer, organizationId: buyer, role: 'owner' })
    await db.insert(plan).values({
      id: planId,
      key: planId,
      name: 'Credits',
      type: 'credit_pack',
      credits: 100,
      features: DEFAULT_FREE_FEATURES,
    })
    await db.insert(planPrice).values({
      id: priceId,
      planId,
      provider: 'stripe',
      providerPriceId: priceId,
      amount: order.amount,
      currency: order.currency,
    })
    await db.insert(aiTask).values({
      id: taskId,
      workspaceId: buyer,
      userId: buyer,
      kind: 'video',
      memeId: 'dance',
      modelKey: 'meme-dance',
      provider: 'fal',
      providerRequestKey: taskId,
      priority: 'free',
      pricing: { mode: 'per_call', credits: 5 },
      input: {
        params: {},
        providerModelId: 'fal-ai/fixture',
        unitsLimit: 1,
        fileParams: [],
        storageBytes: 1000,
      },
      deadlineAt: new Date(Date.now() + 3_600_000),
    })
    // 让本地 Workflow 运行到提交步骤，避免生成媒体或发出服务商请求。
    const submitted = { jobId: '', sync: null, stopped: true }
    await instance.modify((m) => m.mockStepResult({ name: 'submit' }, submitted))
    const send = vi.fn(async (_body: unknown) => {})
    const response = await handleBillingWebhook(
      new Request('https://example.test/api/billing/webhooks/stripe', {
        method: 'POST',
        body: '{}',
      }),
      'stripe',
      { db, providers: { stripe: provider }, subscriptionCreditGraceHours: 24, queue: { send } },
    )
    expect(response.status).toBe(200)
    expect(
      await db.select().from(creditGrant).where(eq(creditGrant.workspaceId, buyer)),
    ).toMatchObject([{ source: 'purchase', amount: 100 }])
    const task = () => db.query.aiTask.findFirst({ where: eq(aiTask.id, taskId) })
    expect(await task()).toMatchObject({
      priority: 'paid',
      status: 'queued',
      workflowInstanceId: null,
    })
    const wake = send.mock.calls
      .map(([body]) => body)
      .filter(
        (body) =>
          typeof body === 'object' &&
          body !== null &&
          'type' in body &&
          body.type === 'meme.queue.drain',
      )
    expect(wake).toHaveLength(1)
    const batch = createMessageBatch('memewhirl-events', [
      { id: eventId, attempts: 1, timestamp: now, body: wake[0] },
    ])
    await worker.queue(batch, env)
    expect((await getQueueResult(batch, createExecutionContext())).explicitAcks).toEqual([eventId])
    expect(await task()).toMatchObject({ workflowInstanceId: taskId })
    expect(await instance.waitForStepResult({ name: 'submit' })).toEqual(submitted)
    await instance.waitForStatus('complete')
  } finally {
    await instance.dispose()
    await sql`delete from ai_task where id=${taskId}`
    await sql`delete from credit_ledger where workspace_id=${buyer}`
    await sql`delete from credit_grant where workspace_id=${buyer}`
    await sql`delete from payment where workspace_id=${buyer}`
    await sql`delete from purchase where workspace_id=${buyer}`
    await sql`delete from billing_customer where workspace_id=${buyer}`
    await sql`delete from webhook_event where provider_event_id=${eventId}`
    await sql`delete from plan_price where id=${priceId}`
    await sql`delete from plan where id=${planId}`
    await sql`delete from member where organization_id=${buyer}`
    await sql`delete from organization where id=${buyer}`
    await sql`delete from "user" where id=${buyer}`
    await db.close()
  }
})

it('心跳里的删号清理遇到缓存连续删除失败：任务照常报错，经事件队列只发一条 cache.failing', async () => {
  const db = createDb(env.HYPERDRIVE)
  const id = crypto.randomUUID()
  const keys = Array.from({ length: 5 }, (_, i) => `revoked-${id}-${i}`)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const sent: unknown[] = []
  const failing = {
    get: async () => {
      throw new Error('kv unavailable')
    },
    put: async () => {
      throw new Error('kv unavailable')
    },
    delete: async () => {
      throw new Error('kv unavailable')
    },
  }
  await db.$client`insert into verification (id,identifier,value,expires_at,created_at,updated_at)
    values (${id},${`deletion-cleanup:${id}`},${JSON.stringify(keys)},now()+interval '1 hour',now(),now())`
  try {
    const broken = {
      ...env,
      CACHE: failing,
      EVENTS_QUEUE: { send: async (message: unknown) => void sent.push(message) },
    } as unknown as typeof env
    await expect(
      worker.scheduled(createScheduledController({ cron: HEARTBEAT_CRON }), broken),
    ).rejects.toThrow()
    const alerts = sent.flatMap(
      (message) => (message as { operations: { event: string; sourceId: string }[] }).operations,
    )
    const cache = alerts.filter((event) => event.event === 'cache.failing')
    expect(cache).toHaveLength(1)
    expect(cache[0]?.sourceId).toMatch(/^write:\d{4}-\d{2}-\d{2}$/)
    expect(JSON.stringify(sent)).not.toContain('revoked-')
  } finally {
    await db.$client`delete from verification where id=${id}`
  }
})
