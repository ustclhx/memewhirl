import { createFileRoute } from '@tanstack/react-router'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { staticTrail } from '../features/marketing/page-links.tsx'
import { OBSESSION_POSTER, obsessionSeoPage } from '../features/obsession/seo.ts'
import { ObsessionPage } from '../features/obsession/ui/page.tsx'
import { withMessageDescription } from '../features/seo/descriptions.ts'
import { originFromMatches, pageHead } from '../features/seo/metadata.ts'
import { mainLabel } from '../features/seo/page-links.ts'
import { breadcrumbListData } from '../features/seo/structured-data.ts'
import { getLocale } from '../paraglide/runtime.js'

// 免费滑块动画页（openspec add-obsession-animation）：构建期预渲染，不读数据库、不调接口；
// 画面与导出都在浏览器里完成。首帧海报预加载，挂载后由画布接管。
// 常见问题的结构化数据放在页面正文（ui/page.tsx）：路由 head 不拆包，写在这里会让各页都下载这些文案。
export const Route = createFileRoute('/obsession-animation')({
  head: ({ matches }) => {
    const page = withMessageDescription(obsessionSeoPage(getLocale()))
    const appUrl = originFromMatches(matches)
    const head = pageHead(page, appUrl, [
      breadcrumbListData(staticTrail(page.path, page.locale), mainLabel(page), appUrl, page.locale),
    ])
    return {
      ...head,
      links: [
        ...head.links,
        { rel: 'preload', as: 'image', href: OBSESSION_POSTER, fetchPriority: 'high' },
      ],
    }
  },
  component: () => (
    <MarketingShell>
      <ObsessionPage />
    </MarketingShell>
  ),
})
