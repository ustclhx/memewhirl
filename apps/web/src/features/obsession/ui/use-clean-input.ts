import { useState, useSyncExternalStore } from 'react'
import { currentFallback, subscribeFallback } from '../input.ts'

/**
 * 输入框状态：保留访客的原始输入，显示值每次由它清理得出。
 * 旧浏览器的分词回退加载完成后重新渲染，按原始输入重新校验、截断与计数。
 */
export function useCleanInput(initial: string | (() => string), clean: (raw: string) => string) {
  const [raw, setRaw] = useState(initial)
  useSyncExternalStore(subscribeFallback, currentFallback, currentFallback)
  return [clean(raw), setRaw] as const
}
