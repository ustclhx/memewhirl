import { templateConfig } from '../../server/template-config.ts'
import { withBrand } from './page-title.ts'

/**
 * 标签页与分享标题：页面名在前、产品名在后（「Pricing | MemeWhirl」），没有页面名时只写产品名；
 * 「页面名 | 产品名」超过搜索结果的显示宽度时只用页面名（withBrand，模板 #680、#688）。
 * 所有路由的 head 标题都经这里生成（document-title.test.ts 检查），分隔符也只在这一处。
 */
export function documentTitle(page?: string): string {
  return page ? withBrand(page, templateConfig.app.name) : templateConfig.app.name
}
