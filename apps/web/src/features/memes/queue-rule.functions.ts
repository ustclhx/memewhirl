import { dbSettingStore, getSetting } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import { createServerFn } from '@tanstack/react-start'
import { getWebRuntime } from '../../server/runtime.ts'
import { resolveFreeLaneRule } from './queue-copy.ts'

/** 共享缓存未命中时查库的时限：数据库挂起不回应时 /pricing、梗页不能等到连接超时才出首字节 */
export const FREE_LANE_RULE_DB_TIMEOUT_MS = 1500

export const getPublicFreeLaneRule = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const runtime = getWebRuntime()
    const store = dbSettingStore(runtime.publicDb)
    const value = await getSetting(
      {
        // 只给查库加时限：超时抛错后 getSetting 不会写缓存，缓存命中时不经过这里
        store: { find: (key) => withinLimit(store.find(key)) },
        cache: runtime.cache,
      },
      'meme.freeLaneRule',
    )
    return resolveFreeLaneRule(value)
  } catch (error) {
    log.warn('meme.free_lane_rule_read_failed', { error })
    return resolveFreeLaneRule()
  }
})

async function withinLimit<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  // 超时后原查询仍可能失败，避免成为未处理的 rejection
  read.catch(() => {})
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Free lane rule database timeout')),
          FREE_LANE_RULE_DB_TIMEOUT_MS,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
