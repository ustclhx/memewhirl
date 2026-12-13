import { createFileRoute, redirect } from '@tanstack/react-router'
import { GrowthForm } from '../features/growth/forms.tsx'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { homeHeroMemes, posterPreloads } from '../features/memes/hero.ts'
import { HomeHero, HowItWorks, PickMeme } from '../features/memes/ui/home.tsx'
import { originFromMatches, pageHead, staticPage } from '../features/seo/metadata.ts'
import { organizationData, websiteData } from '../features/seo/structured-data.ts'
import { getLocale } from '../paraglide/runtime.js'
import { templateConfig } from '../server/template-config.ts'

// 首页（视觉规格第 5 节）：页头、首屏、Pick a meme、How it works、页脚。
// 梗卡片与示例视频都来自梗配置；构建期预渲染不依赖数据库。
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    if (!templateConfig.marketing.enabled) throw redirect({ to: '/app' })
  },
  head: ({ matches }) => {
    if (!templateConfig.marketing.enabled) return {}
    const appUrl = originFromMatches(matches)
    const head = pageHead(staticPage('/', getLocale()), appUrl, [
      organizationData(appUrl),
      websiteData(appUrl),
    ])
    return { ...head, links: [...head.links, ...posterPreloads(homeHeroMemes())] }
  },
  component: HomePage,
})

function HomePage() {
  return (
    <MarketingShell>
      <HomeHero />
      <PickMeme />
      <HowItWorks />
      {templateConfig.features.waitlist ? <GrowthForm feature="waitlist" /> : null}
      {templateConfig.features.newsletter ? <GrowthForm feature="newsletter" /> : null}
      <p data-testid="version" aria-hidden="true" className="sr-only">
        v{__APP_VERSION__}
      </p>
    </MarketingShell>
  )
}
