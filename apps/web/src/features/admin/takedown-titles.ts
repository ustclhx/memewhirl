import { m } from '../../paraglide-admin/messages.js'
import type { AdminLocale } from './admin-locale.ts'

/**
 * 投诉处理页标题：路由的 beforeLoad 经 import() 取，head 读 context。
 * beforeLoad 与 head 不按路由拆包，静态导入后台文案会进所有页面的水合脚本；本模块别处不要静态导入。
 */
export function takedownReportsTitle(locale: AdminLocale) {
  return m.admin_takedown_title({}, { locale })
}
