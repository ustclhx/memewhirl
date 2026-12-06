import { redirect } from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchTaskProgress, pollMemeTask } from './polling.ts'

describe('生成中恢复进度', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('document', new EventTarget())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it.each(['登录跳转', 'HTTP 401'])('遇到%s只去登录一次，切回标签也不再轮询', async (failure) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
    const load = vi
      .fn()
      .mockResolvedValueOnce({ status: 'running' })
      .mockImplementation(async () => {
        if (failure === '登录跳转') throw redirect({ href: '/login' })
        await fetchTaskProgress('/progress')
      })
    const options = { load, onTask: vi.fn(), onError: vi.fn(), onSignIn: vi.fn() }
    const poller = pollMemeTask(options)
    await vi.advanceTimersByTimeAsync(2000)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(10000)
    expect(load).toHaveBeenCalledTimes(2)
    expect(options.onSignIn).toHaveBeenCalledTimes(1)
    expect(options.onError).not.toHaveBeenCalled()
    poller.stop()
  })

  it('断网后继续重试并读到终态', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ status: 'succeeded' })
    const options = { load, onTask: vi.fn(), onError: vi.fn(), onSignIn: vi.fn() }
    const poller = pollMemeTask(options)
    await vi.advanceTimersByTimeAsync(12000)
    expect(load).toHaveBeenCalledTimes(2)
    expect(options.onError).toHaveBeenCalledOnce()
    expect(options.onTask).toHaveBeenCalledWith({ status: 'succeeded' })
    expect(options.onSignIn).not.toHaveBeenCalled()
    poller.stop()
  })
})
