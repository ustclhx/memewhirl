import { staticTrail } from '../marketing/page-links.tsx'
import { withMessageDescription } from '../seo/descriptions.ts'
import { pageHead } from '../seo/metadata.ts'
import { breadcrumbListData } from '../seo/structured-data.ts'
import { OBSESSION_BREADCRUMB, OBSESSION_POSTER, obsessionSeoPage } from './seo.ts'

/**
 * 本页 head：标题、描述、分享图、canonical 与面包屑结构化数据，首帧海报预加载。路由与品牌守卫测试共用。
 * 常见问题的结构化数据放在页面正文（ui/page.tsx）：路由 head 不拆包，写在这里会让各页都下载这些文案。
 */
export function obsessionHead(locale: string, appUrl: string) {
  const page = withMessageDescription(obsessionSeoPage(locale))
  const head = pageHead(page, appUrl, [
    // 面包屑末项与页面上可见的面包屑同一个词（obsession_breadcrumb，测试核对）
    breadcrumbListData(staticTrail(page.path, page.locale), OBSESSION_BREADCRUMB, appUrl, locale),
  ])
  return {
    ...head,
    links: [
      ...head.links,
      { rel: 'preload', as: 'image', href: OBSESSION_POSTER, fetchPriority: 'high' as const },
    ],
  }
}
