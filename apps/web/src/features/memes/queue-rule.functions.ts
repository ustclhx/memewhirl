import { dbSettingStore } from '@memewhirl/db'
import { log } from '@memewhirl/shared/log'
import { createServerFn } from '@tanstack/react-start'
import { getWebRuntime } from '../../server/runtime.ts'
import { resolveFreeLaneRule } from './queue-copy.ts'

export const getPublicFreeLaneRule = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const value = await dbSettingStore(getWebRuntime().publicDb).find('meme.freeLaneRule')
    return resolveFreeLaneRule(value)
  } catch (error) {
    log.warn('meme.free_lane_rule_read_failed', { error })
    return resolveFreeLaneRule()
  }
})
