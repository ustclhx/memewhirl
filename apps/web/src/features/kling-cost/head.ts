import { staticTrail } from '../marketing/page-links.tsx'
import { withMessageDescription } from '../seo/descriptions.ts'
import { pageHead } from '../seo/metadata.ts'
import { breadcrumbListData } from '../seo/structured-data.ts'
import { KLING_COST_BREADCRUMB, klingCostSeoPage } from './seo.ts'

/** 本页 head，路由与守卫测试共用。FAQPage 随正文输出（ui/page.tsx）：路由 head 不拆包，写在这里各页都会下载 */
export function klingCostHead(locale: string, appUrl: string) {
  const page = withMessageDescription(klingCostSeoPage(locale))
  return pageHead(page, appUrl, [
    breadcrumbListData(staticTrail(page.path, page.locale), KLING_COST_BREADCRUMB, appUrl, locale),
  ])
}
