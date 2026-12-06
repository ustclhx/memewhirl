import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { getLocale } from '../../paraglide/runtime.js'
import {
  disableFirstTouch,
  FIRST_TOUCH_DISABLED_ATTRIBUTE,
} from '../analytics/first-touch-region.ts'
import { isAllowedHtmlAttribute } from './html-attributes.allowed.ts'
import { resolveHtmlAttributes } from './html-attributes.server.ts'

/** 首屏由服务端计算并序列化；客户端导航只复用已渲染的属性，避免额外 RPC。 */
export const getHtmlAttributes = createIsomorphicFn()
  .server((pathname: string) => {
    const request = getRequest()
    const attributes = resolveHtmlAttributes({
      host: new URL(request.url).host,
      locale: getLocale(),
      pathname,
    })
    if (disableFirstTouch(request.headers)) attributes[FIRST_TOUCH_DISABLED_ATTRIBUTE] = ''
    return attributes
  })
  .client((_pathname: string) => {
    const attributes: Record<string, string> = {}
    for (const { name, value } of document.documentElement.attributes) {
      if (isAllowedHtmlAttribute(name, value)) attributes[name] = value
    }
    return attributes
  })
