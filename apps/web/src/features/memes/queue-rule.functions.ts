import { dbSettingStore, getSetting } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import { createServerFn } from '@tanstack/react-start'
import { OPTIONAL_READ_DEADLINE_MS, readWithin } from '../../server/optional-read.ts'
import { publicRead } from '../../server/public-read.ts'
import { getWebRuntime } from '../../server/runtime.ts'
import { type FreeLaneRule, resolveFreeLaneRule } from './queue-copy.ts'

/**
 * 全站免费排队规则，结果与登录状态无关：/pricing 在浏览器里切换页面时也会调用，声明为公开读取，
 * 带会话的访客调用时不为账号语言唤醒数据库。
 *
 * 返回值：规则是确认读到的结果（库里没有自定义设置时为默认规则）；null 是「这次没确认」——
 * 读取出错，或整次读取（共享缓存读写与查库）没在 OPTIONAL_READ_DEADLINE_MS 内完成。
 * 调用方拿到 null 时不展示具体排队条件，不能把默认规则当成已确认的购买权益。
 * 查库本身也只等同一截止时间，超时在 getSetting 内抛错，迟到的库值不写缓存；
 * 已读到结果、只是缓存写入慢时，写入交给后台继续，不挡返回。
 */
export const getPublicFreeLaneRule = createServerFn({ method: 'GET' })
  .middleware([publicRead])
  .handler(async (): Promise<FreeLaneRule | null> => {
    let runtime: ReturnType<typeof getWebRuntime>
    try {
      runtime = getWebRuntime()
    } catch (error) {
      log.warn('meme.free_lane_rule_read_failed', { error })
      return null
    }
    try {
      const store = dbSettingStore(runtime.publicDb)
      const read = getSetting(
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
      const result = await readWithin(read, OPTIONAL_READ_DEADLINE_MS)
      if (result.done) return resolveFreeLaneRule(result.value)
      runtime.background?.waitUntil(
        read.then(
          () => undefined,
          (error) => log.warn('meme.free_lane_rule_read_failed', { error }),
        ),
      )
      log.warn('meme.free_lane_rule_read_slow', { deadlineMs: OPTIONAL_READ_DEADLINE_MS })
      return null
    } catch (error) {
      log.warn('meme.free_lane_rule_read_failed', { error })
      return null
    }
  })
