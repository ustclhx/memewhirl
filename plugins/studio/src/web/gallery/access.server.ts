import { getWebRuntime, pluginUnavailable } from '@web/server/runtime.ts'
import { templateConfig } from '@web/server/template-config.ts'
import { isStudioGalleryEnabled } from '../../kinds.ts'

/** 在读取会话、数据或边缘缓存之前处理关闭和缺少绑定两种状态。 */
export function studioGalleryUnavailable(): Response | undefined {
  const headers = { 'cache-control': 'no-store' }
  if (!isStudioGalleryEnabled(templateConfig))
    return new Response('Not found', { status: 404, headers })
  if (pluginUnavailable(getWebRuntime(), 'studio'))
    return new Response('Service unavailable', { status: 503, headers })
}
