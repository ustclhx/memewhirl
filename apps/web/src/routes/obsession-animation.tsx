import { createFileRoute } from '@tanstack/react-router'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { obsessionHead } from '../features/obsession/head.ts'
import { ObsessionPage } from '../features/obsession/ui/page.tsx'
import { originFromMatches } from '../features/seo/metadata.ts'
import { getLocale } from '../paraglide/runtime.js'

// 免费滑块动画页（openspec add-obsession-animation）：构建期预渲染，不读数据库、不调接口；
// 画面与导出都在浏览器里完成。首帧海报预加载，挂载后由画布接管。
export const Route = createFileRoute('/obsession-animation')({
  head: ({ matches }) => obsessionHead(getLocale(), originFromMatches(matches)),
  component: () => (
    <MarketingShell>
      <ObsessionPage />
    </MarketingShell>
  ),
})
