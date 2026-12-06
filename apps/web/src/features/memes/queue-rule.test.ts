import { expect, it, vi } from 'vitest'
import { getQueueCopy } from './queue-copy.ts'
import { getPublicFreeLaneRule } from './queue-rule.functions.ts'

const find = vi.hoisted(() => vi.fn<(key: string) => Promise<unknown>>())
vi.mock('@memewhirl/db', () => ({ dbSettingStore: () => ({ find }) }))
vi.mock('@memewhirl/shared/log', () => ({ log: { warn: vi.fn() } }))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ handler: (handler: () => unknown) => handler }),
}))
vi.mock('../../server/runtime.ts', () => ({ getWebRuntime: () => ({ publicDb: {} }) }))
vi.mock('../../paraglide/runtime.js', () => ({ getLocale: () => 'zh' }))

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
  find.mockReset().mockResolvedValue(rule)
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
  find.mockRejectedValueOnce(new Error('Database unavailable'))
  await expect(getPublicFreeLaneRule()).resolves.toBe('has_valid_payment')
})
