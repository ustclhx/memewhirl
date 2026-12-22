import { createFileRoute } from '@tanstack/react-router'
import { klingCostHead } from '../features/kling-cost/head.ts'
import { KlingCostPage } from '../features/kling-cost/ui/page.tsx'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { originFromMatches } from '../features/seo/metadata.ts'
import { getLocale } from '../paraglide/runtime.js'

// Kling 4.5 免费说明与成本计算器（openspec add-kling-cost-page）：构建期预渲染，不读数据库、不调接口
export const Route = createFileRoute('/kling-4-5-cost')({
  head: ({ matches }) => klingCostHead(getLocale(), originFromMatches(matches)),
  component: () => (
    <MarketingShell>
      <KlingCostPage />
    </MarketingShell>
  ),
})
