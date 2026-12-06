import { isRedirect } from '@tanstack/react-router'

// 普通 HTTP 401 会在 Server Function 解码时丢失状态，先保留其明确的登录信号。
export const fetchTaskProgress: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (response.status === 401) throw Object.assign(new Error('Sign in required'), { status: 401 })
  return response
}

/**
 * 生成页的任务轮询：2 秒起步、每次翻倍、最长 10 秒；页面隐藏时暂停并中断请求，回到页面立即再读；
 * 到终态（不再是 queued / running）即停止。与媒体插件的 pollMediaTask 规则相同——
 * 核心应用不能直接导入插件模块（scripts/check-deps.mjs），所以在这里保留一份。
 */
export function pollMemeTask<T extends { status: string }>(options: {
  load: () => Promise<T>
  onTask: (task: T) => void
  onSignIn: () => void
  onError: (error: unknown) => void
}) {
  let delay = 2000
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let stopped = false
  let terminal = false

  async function load() {
    if (stopped || document.hidden) return
    const current = ++generation
    try {
      const task = await options.load()
      if (stopped || current !== generation) return
      terminal = !['queued', 'running'].includes(task.status)
      options.onTask(task)
    } catch (error) {
      if (stopped || current !== generation) return
      if (
        (isRedirect(error) && (error.options.href === '/login' || error.options.to === '/login')) ||
        (typeof error === 'object' &&
          error !== null &&
          (('status' in error && error.status === 401) ||
            ('code' in error && error.code === 'SESSION_REQUIRED')))
      ) {
        terminal = true
        options.onSignIn()
      } else {
        options.onError(error)
      }
    }
    if (!stopped && !document.hidden && !terminal) {
      timer = setTimeout(() => void load(), delay)
      delay = Math.min(delay * 2, 10000)
    }
  }
  function visibility() {
    clearTimeout(timer)
    generation += 1
    if (!document.hidden && !terminal) {
      delay = 2000
      void load()
    }
  }
  document.addEventListener('visibilitychange', visibility)
  void load()
  return {
    stop() {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    },
  }
}
