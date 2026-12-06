import type { QueueBatch, QueueMessage, WorkflowStep } from '@memewhirl/platform'
import { logJobObserver } from '@memewhirl/shared/log'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type MediaRunnerDeps, runMediaTask } from '../../../plugins/media/src/jobs/media-runner.ts'
import { consumeJobsBatch, type JobsContext, runJobsSchedule } from '../src/handlers.ts'

// 两个 drain 入口与媒体执行器在真实生成未开放时直接返回：不读数据库、不排出队列、不启动工作流、不提交模型
const mocks = vi.hoisted(() => ({
  drain: vi.fn(async () => ({ guard: { processed: 0 } })),
  idle: vi.fn(async () => false),
  reconcile: vi.fn(async () => true),
}))
vi.mock('@memewhirl/ai', async (original) => ({
  ...(await original<typeof import('@memewhirl/ai')>()),
  drainMemeQueue: mocks.drain,
  isMemeQueueIdle: mocks.idle,
  reconcileMemeQueueActivity: mocks.reconcile,
}))
vi.mock('../src/bulk-jobs.ts', async (original) => ({
  ...(await original<typeof import('../src/bulk-jobs.ts')>()),
  reportBulkJob: vi.fn(async () => {}),
}))

const workflow = { create: vi.fn(), get: vi.fn() }
const business = vi.fn(() => ({}))
const context = {
  config: {},
  db: { business },
  cache: {},
  emailQueue: { send: vi.fn() },
  emailTransport: { transport: 'log' },
  files: { available: true, value: { delete: vi.fn() } },
  observer: logJobObserver,
  mediaWorkflow: workflow,
} as unknown as JobsContext

function drainMessage() {
  return {
    body: { type: 'meme.queue.drain' },
    id: 'meme-drain',
    attempts: 1,
    ack: vi.fn(),
    retry: vi.fn(),
  } as unknown as QueueMessage<unknown> & {
    ack: ReturnType<typeof vi.fn>
    retry: ReturnType<typeof vi.fn>
  }
}
const event = (message: QueueMessage<unknown>) =>
  consumeJobsBatch(
    { queue: 'memewhirl-events', messages: [message] } as unknown as QueueBatch<unknown>,
    context,
  )
// 整点触发不受空闲跳过影响，开放时一定排出
const cron = () => runJobsSchedule('* * * * *', new Date('2026-12-06T00:00:00Z'), context)

function recordingStep() {
  const names: string[] = []
  const step = {
    async do(name: string, ...rest: unknown[]) {
      names.push(name)
      return (rest.at(-1) as () => Promise<unknown>)()
    },
    async waitForEvent(name: string) {
      names.push(name)
      throw new Error('Event timeout')
    },
    async sleep(name: string) {
      names.push(name)
    },
  } as unknown as WorkflowStep
  return { step, names }
}
const provider = vi.fn()
const deps = {
  get db(): never {
    throw new Error('Database must not be accessed')
  },
  provider,
  params: vi.fn(),
  persist: vi.fn(),
  callbackOrigin: 'https://app.example.test',
  callbackSecret: 'fixture',
} as unknown as MediaRunnerDeps

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('真实生成未开放时 jobs 不生成', () => {
  it('事件队列的 meme.queue.drain：不排出、不启动工作流，消息照常确认不重试', async () => {
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    const message = drainMessage()
    await event(message)
    expect(mocks.drain).not.toHaveBeenCalled()
    expect(workflow.create).not.toHaveBeenCalled()
    expect(message.ack).toHaveBeenCalledOnce()
    expect(message.retry).not.toHaveBeenCalled()
  })

  it('每分钟任务：先于读队列信号与数据库返回', async () => {
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    await cron()
    expect(mocks.drain).not.toHaveBeenCalled()
    expect(business).not.toHaveBeenCalled()
    expect(workflow.create).not.toHaveBeenCalled()
  })

  it('生产构建漏设开关同样不排出', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'production')
    const message = drainMessage()
    await event(message)
    await cron()
    expect(mocks.drain).not.toHaveBeenCalled()
    expect(message.ack).toHaveBeenCalledOnce()
  })

  it('开放时两个入口照旧排出队列', async () => {
    vi.stubGlobal('__MEME_GENERATION__', 'open')
    const message = drainMessage()
    await event(message)
    expect(message.ack).toHaveBeenCalledOnce()
    await cron()
    expect(mocks.drain).toHaveBeenCalledTimes(2)
  })

  it('媒体执行器：关闭时不读任务、不提交模型、不结算，正常结束（不当失败、不重试）', async () => {
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    const { step, names } = recordingStep()
    await expect(runMediaTask('019bb460-a610-7000-8000-000000000009', step, deps)).resolves.toEqual(
      {
        status: 'generation_closed',
      },
    )
    expect(names).toEqual([])
    expect(provider).not.toHaveBeenCalled()
    expect(deps.persist).not.toHaveBeenCalled()
  })

  it('媒体执行器：开放时照旧进入读任务步骤', async () => {
    const { step, names } = recordingStep()
    await expect(runMediaTask('019bb460-a610-7000-8000-000000000009', step, deps)).rejects.toThrow(
      'Database must not be accessed',
    )
    expect(names).toEqual(['load-task'])
  })
})
