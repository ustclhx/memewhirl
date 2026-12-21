import { createFileRoute, notFound as featureNotFound, useRouter } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { trackEvent } from '../features/analytics/track.ts'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { StaticPageBreadcrumb, staticTrail } from '../features/marketing/page-links.tsx'
import { getMarketingPricing } from '../features/marketing/pricing.functions.ts'
import {
  groupPricingPlans,
  marketingPlans,
  packExpiryDays,
} from '../features/marketing/pricing-data.ts'
import { pricingFaqItems } from '../features/marketing/pricing-faq.ts'
import { useLivePricing } from '../features/marketing/pricing-live.ts'
import {
  PricingBody,
  PricingError,
  PricingFacts,
  PricingFaq,
  PricingGroups,
  PricingGuide,
  PricingHero,
  type PricingKind,
  PricingSkeleton,
  pricingKind,
} from '../features/marketing/pricing-page.tsx'
import type { FreeLaneRule } from '../features/memes/queue-copy.ts'
import { getPublicFreeLaneRule } from '../features/memes/queue-rule.functions.ts'
import { originFromMatches, pageHead, staticPage } from '../features/seo/metadata.ts'
import { mainLabel } from '../features/seo/page-links.ts'
import { breadcrumbListData, faqData, pricingData } from '../features/seo/structured-data.ts'
import { getLocale } from '../paraglide/runtime.js'
import { templateConfig } from '../server/template-config.ts'

/** 价格目录与免费排队规则并行读取；排队规则没确认（null）时 FAQ 不列排队这一问 */
async function loadPricingPage() {
  const [catalog, freeLaneRule] = await Promise.all([
    getMarketingPricing(),
    getPublicFreeLaneRule().catch(() => null),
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
      // 构建快照态的可买状态与金额都未确认，不输出套餐报价（不能宣称缺货），水合后取到实时目录
      ...(loaderData && !loaderData.catalog.snapshot
        ? pricingData(loaderData.catalog, appUrl, page.locale)
        : []),
      // 与页面常见问题同源；排队这一问只在规则确认后同时出现在页面和结构化数据里
      faqData(pricingFaqItems(loaderData?.freeLaneRule)),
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
  freeLaneRule?: FreeLaneRule | null | undefined
}) {
  return (
    <MarketingShell>
      <StaticPageBreadcrumb path="/pricing" className="mx-auto max-w-6xl px-4 pt-12 md:px-8" />
      <PricingHero kind={kind} />
      {facts}
      <PricingBody>{children}</PricingBody>
      <PricingGuide freeLaneRule={freeLaneRule} />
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

/** 快重读（cachedOnly）在生产只查共享缓存（本地、预发或冒烟构建开启模拟支付时限时直读），小时轮询正常读取 */
const readPricing = (cachedOnly: boolean, signal: AbortSignal) =>
  getMarketingPricing({ data: { cachedOnly }, signal })

/** 首屏没确认排队规则（null）时，水合后补读一次；确认前 FAQ 不列排队这一问 */
function useConfirmedRule(initial: FreeLaneRule | null) {
  const [rule, setRule] = useState(initial)
  useEffect(() => {
    setRule(initial)
    if (initial) return
    let active = true
    getPublicFreeLaneRule().then(
      (next) => {
        if (active && next) setRule(next)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [initial])
  return rule
}

function PricingPage() {
  const router = useRouter()
  const { catalog: initialCatalog, freeLaneRule: initialRule } = Route.useLoaderData()
  const freeLaneRule = useConfirmedRule(initialRule)
  const { catalog, status } = useLivePricing(initialCatalog, readPricing)
  const settled = status === 'ready'
  useEffect(() => trackEvent('paywall_view'), [])
  const groups = groupPricingPlans(marketingPlans(catalog))
  const kind = pricingKind(groups)
  const both = kind === 'both' && groups.subscriptions.length > 0
  return (
    <PricingFrame
      kind={kind}
      freeLaneRule={freeLaneRule}
      facts={
        settled && both ? <PricingFacts packExpiry={packExpiryDays(groups.creditPacks)} /> : null
      }
    >
      {settled ? (
        <PricingGroups
          groups={groups}
          paymentsAvailable={catalog.prices.some((price) => price.available)}
        />
      ) : status === 'unavailable' ? (
        // 冷缓存重读用尽仍没有正式目录：不展示构建快照里的示例金额，交给访客重试（重新读取并调度刷新）
        <PricingError onRetry={() => void router.invalidate()} />
      ) : (
        <PricingSkeleton />
      )}
    </PricingFrame>
  )
}
