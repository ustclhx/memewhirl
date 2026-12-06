import { templateConfig } from '../../server/template-config.ts'

/**
 * 标签页与分享标题：页面名在前、产品名在后（「Pricing | MemeWhirl」），没有页面名时只写产品名。
 * 所有路由的 head 标题都经这里生成（document-title.test.ts 检查），
 * 内页标题因此都带产品名，分隔符也只在这一处。
 */
export function documentTitle(page?: string): string {
  return page ? `${page} | ${templateConfig.app.name}` : templateConfig.app.name
}
