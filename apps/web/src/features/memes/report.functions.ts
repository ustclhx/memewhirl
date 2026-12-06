import { createServerFn } from '@tanstack/react-start'
import { getWebRuntime } from '../../server/runtime.ts'

/** 投诉页的人机验证 site key：接口总是校验 Turnstile，未配置时页面提示稍后再试 */
export const getReportFormOptions = createServerFn({ method: 'GET' }).handler(() => ({
  siteKey: getWebRuntime().config.TURNSTILE_SITE_KEY ?? null,
}))
