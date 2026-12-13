import { log } from '@memewhirl/shared/log'
import { beforeEach, expect, it, vi } from 'vitest'
import { ANNOUNCEMENT_DB_TIMEOUT_MS, getAnnouncement } from './settings-announcement.functions.ts'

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
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ handler: (handler: () => unknown) => handler }),
}))
vi.mock('../../server/runtime.ts', () => ({ getWebRuntime: () => ({ db: {}, cache }) }))

beforeEach(() => {
  find.mockReset()
  data.clear()
})

it('数据库挂起不回应时按时限返回空公告，且不写缓存', async () => {
  vi.useFakeTimers()
  try {
    find.mockReturnValueOnce(new Promise(() => {}))
    const result = getAnnouncement()
    await vi.advanceTimersByTimeAsync(ANNOUNCEMENT_DB_TIMEOUT_MS)
    await expect(result).resolves.toBe('')
    expect(log.warn).toHaveBeenCalledWith('site.announcement_read_failed', {
      error: expect.any(Error),
    })
    expect(data.size).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('缓存命中时不查库', async () => {
  data.set('setting:site.announcement', JSON.stringify({ v: 'cached' }))
  await expect(getAnnouncement()).resolves.toBe('cached')
  expect(find).not.toHaveBeenCalled()
})
