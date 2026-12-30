import { createFileRoute, notFound } from '@tanstack/react-router'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { staticTrail } from '../features/marketing/page-links.tsx'
import { landingMemes } from '../features/memes/config.ts'
import { loadMemeContent } from '../features/memes/content.ts'
import { memeFaq } from '../features/memes/faq.ts'
import { posterPreloads } from '../features/memes/hero.ts'
import { memeSeoPage } from '../features/memes/seo.ts'
import { MemeLanding } from '../features/memes/ui/landing.tsx'
import { withMessageDescription } from '../features/seo/descriptions.ts'
import { originFromMatches, pageHead } from '../features/seo/metadata.ts'
import { mainLabel } from '../features/seo/page-links.ts'
import { breadcrumbListData, faqData } from '../features/seo/structured-data.ts'
import { getLocale } from '../paraglide/runtime.js'

// 梗落地页（design D10）：地址、文案、示例与常见问题都来自梗配置，加梗不加路由文件。
// 构建期预渲染（features/marketing/prerender.ts），不读数据库；未知地址 404。
export const Route = createFileRoute('/$memeSlug')({
  beforeLoad: ({ params }) => {
    const meme = landingMemes.find((item) => item.slug === params.memeSlug)
    if (!meme) throw notFound()
    return { meme }
  },
  loader: async ({ context: { meme } }) => ({ meme, content: await loadMemeContent(meme.id) }),
  head: ({ matches, loaderData }) => {
    if (!loaderData) return {}
    const { meme, content } = loaderData
    const page = withMessageDescription(memeSeoPage(meme, getLocale()))
    const appUrl = originFromMatches(matches)
    const head = pageHead(page, appUrl, [
      breadcrumbListData(staticTrail(page.path, page.locale), mainLabel(page), appUrl, page.locale),
      faqData(memeFaq(meme, content)),
    ])
    return { ...head, links: [...head.links, ...posterPreloads([meme])] }
  },
  component: MemeLandingPage,
})

function MemeLandingPage() {
  const { meme, content } = Route.useLoaderData()
  return (
    <MarketingShell>
      <MemeLanding meme={meme} content={content} />
    </MarketingShell>
  )
}
