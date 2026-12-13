import { log } from '@memewhirl/shared/log'
import { beforeEach, expect, it, vi } from 'vitest'
import { OPTIONAL_READ_DEADLINE_MS } from '../../server/optional-read.ts'
import { getQueueCopy } from './queue-copy.ts'
import { getPublicFreeLaneRule } from './queue-rule.functions.ts'

const find = vi.hoisted(() => vi.fn<(key: string) => Promise<unknown>>())
const data = new Map<string, string>()
/** 共享缓存的读取延迟（毫秒），模拟缓存慢 */
let cacheDelay = 0
const cache = {
  get: async (key: string) => {
    if (cacheDelay) await new Promise((resolve) => setTimeout(resolve, cacheDelay))
    return data.get(key) ?? null
  },
  async put(key: string, value: string) {
    data.set(key, value)
  },
}
const background: Promise<unknown>[] = []
vi.mock(import('@memewhirl/db'), async (original) => ({
  ...(await original()),
  dbSettingStore: () => ({ find }),
}))
vi.mock('@memewhirl/shared/log', () => ({ log: { warn: vi.fn() } }))
vi.mock('@tanstack/react-start', () => {
  const builder = { middleware: () => builder, handler: (handler: () => unknown) => handler }
  return { createServerFn: () => builder, createMiddleware: () => ({ client: () => ({}) }) }
})
vi.mock('../../server/runtime.ts', () => ({
  getWebRuntime: () => ({
    publicDb: {},
    cache,
    background: { waitUntil: (task: Promise<unknown>) => void background.push(task) },
  }),
}))
vi.mock('../../paraglide/runtime.js', () => ({ getLocale: () => 'zh' }))

beforeEach(() => {
  find.mockReset()
  data.clear()
  cacheDelay = 0
  background.length = 0
  vi.mocked(log.warn).mockClear()
})

it('首次读取公开排队规则时写入全站缓存，再次读取命中缓存不再查库', async () => {
  const rule = 'no_purchased_credits_in_hold'
  find.mockResolvedValueOnce(rule)
  await expect(getPublicFreeLaneRule()).resolves.toBe(rule)
  expect(find.mock.calls).toEqual([['meme.freeLaneRule']])
  expect(data.has('setting:meme.freeLaneRule')).toBe(true)

  find.mockClear()
  await expect(getPublicFreeLaneRule()).resolves.toBe(rule)
  expect(find).not.toHaveBeenCalled()
})

it.each([
  {
    rule: 'has_valid_payment',
    en: "Buy any credit pack and your future videos skip the free line. Fully refunded or charged-back purchases don't count.",
    zh: '买过任意一个积分包，以后生成的视频都优先排队。已全额退款或被拒付的订单不算。',
  },
  {
    rule: 'no_purchased_credits_in_hold',
    en: 'Videos made with purchased credits skip the free line.',
    zh: '只有用到购买积分的视频才会优先排队。',
  },
])('只读取公开的排队规则，并按 $rule 显示对应语言的说明', async ({ rule, en, zh }) => {
  find.mockResolvedValue(rule)
  const current = await getPublicFreeLaneRule()
  expect(find.mock.calls).toEqual([['meme.freeLaneRule']])
  expect(getQueueCopy(current, 'en')).toBe(en)
  expect(getQueueCopy(current)).toBe(zh)
  expect(getQueueCopy(current, 'fr')).toBe(en)
})

it.each([undefined, { invalid: true }])('缺少设置或设置无效时返回有效付款规则', async (value) => {
  find.mockResolvedValueOnce(value)
  await expect(getPublicFreeLaneRule()).resolves.toBe('has_valid_payment')
})

it('读取设置失败时返回「未确认」（null），不写缓存', async () => {
  const error = new Error('Database unavailable')
  find.mockRejectedValueOnce(error)
  await expect(getPublicFreeLaneRule()).resolves.toBeNull()
  expect(log.warn).toHaveBeenCalledWith('meme.free_lane_rule_read_failed', { error })
  expect(data.size).toBe(0)
})

it('库里是非默认规则但查库超过截止时间：返回「未确认」而不是默认规则，迟到的库值不写缓存', async () => {
  vi.useFakeTimers()
  try {
    find.mockReturnValueOnce(
      new Promise((resolve) => setTimeout(() => resolve('no_purchased_credits_in_hold'), 650)),
    )
    const result = getPublicFreeLaneRule()
    await vi.advanceTimersByTimeAsync(OPTIONAL_READ_DEADLINE_MS)
    await expect(result).resolves.toBeNull()
    await vi.advanceTimersByTimeAsync(1000)
    await Promise.allSettled(background)
    expect(data.size).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('共享缓存慢、数据库挂起：整次读取在截止时间内按「未确认」返回', async () => {
  vi.useFakeTimers()
  try {
    cacheDelay = 800
    find.mockReturnValueOnce(new Promise(() => {}))
    let settled: unknown = 'pending'
    void getPublicFreeLaneRule().then((value) => {
      settled = value
    })
    await vi.advanceTimersByTimeAsync(OPTIONAL_READ_DEADLINE_MS)
    expect(settled).toBeNull()
    expect(log.warn).toHaveBeenCalledWith('meme.free_lane_rule_read_slow', {
      deadlineMs: OPTIONAL_READ_DEADLINE_MS,
    })
    // 后台继续的读取最终也不把挂起查库的结果写进缓存
    await vi.advanceTimersByTimeAsync(2000)
    await Promise.allSettled(background)
    expect(data.size).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('超时作废的读取在管理员保存（删除缓存键）之后迟到，也不把旧规则写回缓存：下一次读取拿到新规则', async () => {
  vi.useFakeTimers()
  try {
    // 共享缓存读 400 毫秒，库里还是旧规则、300 毫秒后返回：整次读取在第 500 毫秒超时
    cacheDelay = 400
    find.mockImplementationOnce(
      () =>
        new Promise((resolve) => setTimeout(() => resolve('no_purchased_credits_in_hold'), 300)),
    )
    const result = getPublicFreeLaneRule()
    await vi.advanceTimersByTimeAsync(OPTIONAL_READ_DEADLINE_MS)
    await expect(result).resolves.toBeNull()
    // 第 600 毫秒管理员把规则改为有效付款并删除缓存键；旧读取的库值第 700 毫秒才到
    await vi.advanceTimersByTimeAsync(100)
    data.delete('setting:meme.freeLaneRule')
    find.mockResolvedValue('has_valid_payment')
    await vi.advanceTimersByTimeAsync(1000)
    expect(data.size).toBe(0)
    expect(background).toHaveLength(0)
    cacheDelay = 0
    await expect(getPublicFreeLaneRule()).resolves.toBe('has_valid_payment')
    expect(JSON.parse(data.get('setting:meme.freeLaneRule') ?? '{}')).toEqual({
      v: 'has_valid_payment',
    })
  } finally {
    vi.useRealTimers()
  }
})

it('截止时间内读到的规则写入共享缓存，下一次直接命中、不再查库', async () => {
  vi.useFakeTimers()
  try {
    cacheDelay = 100
    find.mockImplementationOnce(
      () =>
        new Promise((resolve) => setTimeout(() => resolve('no_purchased_credits_in_hold'), 200)),
    )
    const result = getPublicFreeLaneRule()
    await vi.advanceTimersByTimeAsync(OPTIONAL_READ_DEADLINE_MS)
    await expect(result).resolves.toBe('no_purchased_credits_in_hold')
    find.mockClear()
    const next = getPublicFreeLaneRule()
    await vi.advanceTimersByTimeAsync(cacheDelay)
    await expect(next).resolves.toBe('no_purchased_credits_in_hold')
    expect(find).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})
