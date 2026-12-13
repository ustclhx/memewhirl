import { createFileRoute, notFound as featureNotFound, useRouter } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { trackEvent } from '../features/analytics/track.ts'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { StaticPageBreadcrumb, staticTrail } from '../features/marketing/page-links.tsx'
import { getMarketingPricing } from '../features/marketing/pricing.functions.ts'
import {
  groupPricingPlans,
  marketingPlans,
  PRICING_POLL_MS,
  packExpiryDays,
} from '../features/marketing/pricing-data.ts'
import {
  PricingBody,
  PricingError,
  PricingFacts,
  PricingFaq,
  PricingGroups,
  PricingHero,
  type PricingKind,
  PricingSkeleton,
  pricingKind,
} from '../features/marketing/pricing-page.tsx'
import { getPublicFreeLaneRule } from '../features/memes/queue-rule.functions.ts'
import { originFromMatches, pageHead, staticPage } from '../features/seo/metadata.ts'
import { mainLabel } from '../features/seo/page-links.ts'
import { breadcrumbListData, pricingData } from '../features/seo/structured-data.ts'
import { getLocale } from '../paraglide/runtime.js'
import { templateConfig } from '../server/template-config.ts'

async function loadPricingPage() {
  const [catalog, freeLaneRule] = await Promise.all([
    getMarketingPricing(),
    getPublicFreeLaneRule().catch(() => undefined),
  ])
  return { catalog, freeLaneRule }
}

export const Route = createFileRoute('/pricing')({
  beforeLoad: () => {
    if (!templateConfig.billing.enabled) throw featureNotFound()
  },
  loader: loadPricingPage,
  component: PricingPage,
  pendingComponent: () => (
    <PricingFrame>
      <PricingSkeleton />
    </PricingFrame>
  ),
  errorComponent: PricingFailed,
  head: ({ matches, loaderData }) => {
    const page = staticPage('/pricing', getLocale())
    const appUrl = originFromMatches(matches)
    return pageHead(page, appUrl, [
      breadcrumbListData(staticTrail(page.path, page.locale), mainLabel(page), appUrl, page.locale),
      ...(loaderData ? pricingData(loaderData.catalog, appUrl, page.locale) : []),
    ])
  },
})

function PricingFrame({
  children,
  facts,
  kind,
  freeLaneRule,
}: {
  children: ReactNode
  facts?: ReactNode
  kind?: PricingKind
  freeLaneRule?: Awaited<ReturnType<typeof getPublicFreeLaneRule>> | undefined
}) {
  return (
    <MarketingShell>
      <StaticPageBreadcrumb path="/pricing" className="mx-auto max-w-6xl px-4 pt-12 md:px-8" />
      <PricingHero kind={kind} />
      {facts}
      <PricingBody>{children}</PricingBody>
      <PricingFaq freeLaneRule={freeLaneRule} />
    </MarketingShell>
  )
}

function PricingFailed() {
  const router = useRouter()
  return (
    <PricingFrame>
      <PricingError onRetry={() => void router.invalidate()} />
    </PricingFrame>
  )
}

function PricingPage() {
  const initialData = Route.useLoaderData()
  const [{ catalog, freeLaneRule }, setData] = useState(initialData)
  useEffect(() => trackEvent('paywall_view'), [])
  useEffect(() => {
    setData(initialData)
    let active = true
    const timer = window.setInterval(async () => {
      try {
        const refreshed = await loadPricingPage()
        if (active) setData(refreshed)
      } catch {
        // 网络不可达时保留当前展示；结账入口始终重新读取服务端价格。
      }
    }, PRICING_POLL_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [initialData])
  const groups = groupPricingPlans(marketingPlans(catalog))
  const kind = pricingKind(groups)
  const both = kind === 'both' && groups.subscriptions.length > 0
  return (
    <PricingFrame
      kind={kind}
      freeLaneRule={freeLaneRule}
      facts={both ? <PricingFacts packExpiry={packExpiryDays(groups.creditPacks)} /> : null}
    >
      <PricingGroups
        groups={groups}
        paymentsAvailable={catalog.prices.some((price) => price.available)}
      />
    </PricingFrame>
  )
}
