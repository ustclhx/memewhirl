import { createCloudflareKv } from '@memewhirl/platform/cloudflare'
import { log } from '@memewhirl/shared/log'
import { afterEach, expect, it, vi } from 'vitest'
import { getPublicFreeLaneRule } from './queue-rule.functions.ts'

// 生产接入的真实 Workers KV 适配器（带同键限流重放）与免费排队规则读取一起测：规则缓存写入只发一次，
// 截止后、管理员删除缓存键后不会在退避后重放旧规则。

const find = vi.hoisted(() => vi.fn<(key: string) => Promise<unknown>>())
const runtime = vi.hoisted(() => ({ cache: undefined as unknown }))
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
  getWebRuntime: () => ({ publicDb: {}, cache: runtime.cache }),
}))

afterEach(() => {
  vi.useRealTimers()
})

it('规则缓存写入只发一次：首次被限流（429）后不在截止后、管理员删键后重放旧规则；正常写入仍带 60 秒有效期', async () => {
  vi.useFakeTimers()
  const stored = new Map<string, string>()
  const puts: { value: string; options: unknown }[] = []
  let rateLimitFirst = true
  const binding = {
    get: vi.fn(async (key: string) => stored.get(key) ?? null),
    put: vi.fn(async (key: string, value: string, options?: unknown) => {
      puts.push({ value, options })
      if (rateLimitFirst) {
        rateLimitFirst = false
        throw new Error('KV PUT failed: 429 Too Many Requests')
      }
      stored.set(key, value)
    }),
    delete: vi.fn(async (key: string) => void stored.delete(key)),
  }
  runtime.cache = createCloudflareKv(binding as unknown as KVNamespace)
  find.mockResolvedValueOnce('has_valid_payment')
  // 读到的规则照常返回，写缓存失败只记告警
  await expect(getPublicFreeLaneRule()).resolves.toBe('has_valid_payment')
  expect(log.warn).toHaveBeenCalledWith('meme.free_lane_rule_cache_write_failed', {
    error: expect.any(Error),
  })
  // 第 600 毫秒管理员把规则改掉并删除缓存键；适配器若重放，会在退避（1 秒以上）后写回旧规则
  await vi.advanceTimersByTimeAsync(600)
  stored.delete('setting:meme.freeLaneRule')
  await vi.advanceTimersByTimeAsync(30_000)
  expect(puts).toHaveLength(1)
  expect(stored.size).toBe(0)
  find.mockResolvedValueOnce('no_purchased_credits_in_hold')
  await expect(getPublicFreeLaneRule()).resolves.toBe('no_purchased_credits_in_hold')
  expect(puts).toHaveLength(2)
  expect(puts[1]?.options).toEqual({ expirationTtl: 60 })
  expect(JSON.parse(stored.get('setting:meme.freeLaneRule') ?? '{}')).toEqual({
    v: 'no_purchased_credits_in_hold',
  })
})
