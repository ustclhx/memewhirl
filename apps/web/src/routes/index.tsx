import { createFileRoute, redirect } from '@tanstack/react-router'
import { GrowthForm } from '../features/growth/forms.tsx'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { homeHeroMemes, posterPreloads } from '../features/memes/hero.ts'
import { HomeHero, HowItWorks, homeFaq, PickMeme } from '../features/memes/ui/home.tsx'
import { HomeGuide } from '../features/memes/ui/home-guide.tsx'
import { originFromMatches, pageHead, staticPage } from '../features/seo/metadata.ts'
import { faqData, organizationData, websiteData } from '../features/seo/structured-data.ts'
import { getLocale } from '../paraglide/runtime.js'
import { templateConfig } from '../server/template-config.ts'

// 首页（视觉规格第 5 节）：页头、首屏、Pick a meme、How it works、首屏以下的说明与常见问题、页脚。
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
      faqData(homeFaq()),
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
      <HomeGuide />
      {templateConfig.features.waitlist ? <GrowthForm feature="waitlist" /> : null}
      {templateConfig.features.newsletter ? <GrowthForm feature="newsletter" /> : null}
      <p data-testid="version" aria-hidden="true" className="sr-only">
        v{__APP_VERSION__}
      </p>
    </MarketingShell>
  )
}
