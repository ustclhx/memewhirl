import { dbSettingStore, getSetting } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import { createServerFn } from '@tanstack/react-start'
import { OPTIONAL_READ_DEADLINE_MS, readWithin } from '../../server/optional-read.ts'
import { publicRead } from '../../server/public-read.ts'
import { getWebRuntime } from '../../server/runtime.ts'
import { resolveFreeLaneRule } from './queue-copy.ts'

/**
 * 全站免费排队规则，结果与登录状态无关：/pricing 在浏览器里切换页面时也会调用，声明为公开读取，
 * 带会话的访客调用时不为账号语言唤醒数据库。
 * 共享缓存未命中时查库只等 OPTIONAL_READ_DEADLINE_MS：数据库冷启动或挂起时 /pricing、梗页不跟着等，
 * 超时按默认规则返回，且不写缓存（查库超时在 getSetting 内抛错，getSetting 只在读到结果后写缓存）。
 */
export const getPublicFreeLaneRule = createServerFn({ method: 'GET' })
  .middleware([publicRead])
  .handler(async () => {
    try {
      const runtime = getWebRuntime()
      const store = dbSettingStore(runtime.publicDb)
      const value = await getSetting(
        {
          store: {
            async find(key) {
              const result = await readWithin(store.find(key), OPTIONAL_READ_DEADLINE_MS)
              if (!result.done) throw new Error('Free lane rule database timeout')
              return result.value
            },
          },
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
