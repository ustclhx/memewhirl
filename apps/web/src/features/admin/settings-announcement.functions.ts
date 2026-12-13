import { dbSettingStore, getSetting } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import { createServerFn } from '@tanstack/react-start'
import { getWebRuntime } from '../../server/runtime.ts'

/**
 * 共享缓存未命中时查库的时限。数据库接受连接却不回应时，根布局会一直等公告，所有页面都收不到首字节；
 * 超时按「无公告」处理。这是模板共性问题，本项目先修，模板修复后以模板为准。
 */
export const ANNOUNCEMENT_DB_TIMEOUT_MS = 1500

// 公开入口只返回公告，不暴露后台其余设置。
// 公告不是关键内容：读取失败（数据库不可达、构建期预渲染没有数据库）时按「无公告」处理，
// 不能让根布局的 loader 失败而导致所有页面 500（营销页须在数据库停止时仍可访问）。
export const getAnnouncement = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const runtime = getWebRuntime()
    const store = dbSettingStore(runtime.db)
    return await getSetting(
      {
        // 只给查库加时限：超时抛错后 getSetting 不会写缓存，缓存命中时不经过这里
        store: { find: (key) => withinLimit(store.find(key)) },
        cache: runtime.cache,
      },
      'site.announcement',
    )
  } catch (error) {
    log.warn('site.announcement_read_failed', { error })
    return ''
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
          () => reject(new Error('Announcement database timeout')),
          ANNOUNCEMENT_DB_TIMEOUT_MS,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
