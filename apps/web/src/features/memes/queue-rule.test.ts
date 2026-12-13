import { log } from '@memewhirl/shared/log'
import { beforeEach, expect, it, vi } from 'vitest'
import { OPTIONAL_READ_DEADLINE_MS } from '../../server/optional-read.ts'
import { getQueueCopy } from './queue-copy.ts'
import { getPublicFreeLaneRule } from './queue-rule.functions.ts'

const find = vi.hoisted(() => vi.fn<(key: string) => Promise<unknown>>())
const data = new Map<string, string>()
const cache = {
  get: async (key: string) => data.get(key) ?? null,
  async put(key: string, value: string) {
    data.set(key, value)
  },
}
vi.mock(import('@memewhirl/db'), async (original) => ({
  ...(await original()),
  dbSettingStore: () => ({ find }),
}))
vi.mock('@memewhirl/shared/log', () => ({ log: { warn: vi.fn() } }))
vi.mock('@tanstack/react-start', () => {
  const builder = { middleware: () => builder, handler: (handler: () => unknown) => handler }
  return { createServerFn: () => builder, createMiddleware: () => ({ client: () => ({}) }) }
})
vi.mock('../../server/runtime.ts', () => ({ getWebRuntime: () => ({ publicDb: {}, cache }) }))
vi.mock('../../paraglide/runtime.js', () => ({ getLocale: () => 'zh' }))

beforeEach(() => {
  find.mockReset()
  data.clear()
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

it('公开页读取设置失败时返回有效付款规则', async () => {
  const error = new Error('Database unavailable')
  find.mockRejectedValueOnce(error)
  await expect(getPublicFreeLaneRule()).resolves.toBe('has_valid_payment')
  expect(log.warn).toHaveBeenCalledWith('meme.free_lane_rule_read_failed', { error })
  expect(data.size).toBe(0)
})

it('数据库挂起不回应时按时限回落有效付款规则，且不写缓存', async () => {
  vi.useFakeTimers()
  try {
    find.mockReturnValueOnce(new Promise(() => {}))
    const result = getPublicFreeLaneRule()
    await vi.advanceTimersByTimeAsync(OPTIONAL_READ_DEADLINE_MS)
    await expect(result).resolves.toBe('has_valid_payment')
    expect(log.warn).toHaveBeenCalledWith('meme.free_lane_rule_read_failed', {
      error: expect.any(Error),
    })
    expect(data.size).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
