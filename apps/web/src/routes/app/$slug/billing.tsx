import {
  Button,
  Checkbox,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@memewhirl/ui'
import { ArrowRight } from '@memewhirl/ui/icons'
import {
  createFileRoute,
  notFound as featureNotFound,
  getRouteApi,
  Link,
  useRouter,
} from '@tanstack/react-router'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { trackEvent } from '../../../features/analytics/track.ts'
import { sessionEndMessage } from '../../../features/auth/session-end.ts'
import { useMountedRef } from '../../../features/auth/use-mounted.ts'
import {
  availablePurchaseProviders,
  BillingCard,
  BillingError,
  BillingPageTitle,
  BillingSection,
  billingSections,
  CreditBalance,
  defaultProvider,
  entitlementPlanName,
  FreePlanCard,
  formatBillingDate,
  formatCredits,
  PackOption,
  paymentStatusLabel,
  paymentsUnavailableNotice,
  providerName,
  refundStatusLabel,
  SubscriptionStatusBadge,
  subscriptionStatus,
} from '../../../features/billing/billing-sections.tsx'
import { BillingSkeleton } from '../../../features/billing/billing-skeleton.tsx'
import {
  checkoutCustomer,
  getCustomerBilling,
  manageCustomerSubscription,
} from '../../../features/billing/customer.functions.ts'
import { packSearch, takePackClick } from '../../../features/billing/pack-intent.ts'
import { getCustomerRefunds } from '../../../features/billing/refund.functions.ts'
import { RefundSection } from '../../../features/billing/refund-section.tsx'
import { usePageLocale } from '../../../features/i18n/page-locale.ts'
import { packExpiryDays } from '../../../features/marketing/pricing-data.ts'
import { formatPrice } from '../../../features/marketing/sections/pricing.tsx'
import { holdReloadDuring } from '../../../features/routing/chunk-reload.ts'
import { documentTitle } from '../../../features/seo/document-title.ts'
import { m } from '../../../paraglide/messages.js'
import { getLocale } from '../../../paraglide/runtime.js'
import { templateConfig } from '../../../server/template-config.ts'

export const Route = createFileRoute('/app/$slug/billing')({
  validateSearch: packSearch,
  beforeLoad: () => {
    if (!templateConfig.billing.enabled) throw featureNotFound()
  },
  loader: async ({ params }) => {
    const [billing, refunds] = await Promise.all([
      getCustomerBilling({ data: { slug: params.slug } }),
      getCustomerRefunds({ data: { slug: params.slug } }),
    ])
    return { ...billing, refundView: refunds }
  },
  staleTime: 0,
  head: () => ({ meta: [{ title: documentTitle(m.app_billing()) }] }),
  component: BillingPage,
  pendingComponent: BillingSkeleton,
  errorComponent: BillingFailed,
})

const workspaceRoute = getRouteApi('/app/$slug')

// 免费积分分区的数据来源：注册赠送或每日领取任一开启（R3 合并后每日领取经配置开启）
const dailyConfigured = templateConfig.credits.enabled && templateConfig.credits.dailyEnabled

// 账单金额保留两位小数，与支付渠道账单一致
// 账单金额与支付渠道账单一致，保留两位小数
const money = (amount: number, currency: string) =>
  formatPrice(amount, currency, getLocale(), { exact: true })

function BillingFailed() {
  const router = useRouter()
  return <BillingError onRetry={() => void router.invalidate()} />
}

function BillingPage() {
  const page = Route.useLoaderData()
  const { pack } = Route.useSearch()
  const signupConfigured = page.signupConfigured
  const freeConfigured = signupConfigured || dailyConfigured
  const { dailyCredits } = workspaceRoute.useLoaderData()
  const { slug } = Route.useParams()
  const router = useRouter()
  const pageLocale = usePageLocale()
  const mounted = useMountedRef()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [selectedProvider, setProvider] = useState('')
  const providerId = useId()
  const planId = useId()
  const confirmId = useId()
  const [priceId, setPriceId] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const intent = useRef<{ key: string; uuid: string } | null>(null)
  useEffect(() => setReady(true), [])
  useEffect(() => trackEvent('paywall_view'), [])
  const owner = page.role === 'owner'
  const disabled = !ready || busy || page.readOnly || !owner
  const planOf = (id: string | undefined) => page.catalog.plans.find((plan) => plan.id === id)
  const sections = billingSections({
    plans: page.catalog.plans,
    prices: page.catalog.prices,
    subscriptionCount: page.subscriptions.length,
    summary: page.summary?.credits ?? null,
    freeConfigured,
  })
  const renewing = page.subscriptions.find(
    (sub) =>
      !sub.cancelAtPeriodEnd && ['active', 'trialing', 'past_due', 'paused'].includes(sub.status),
  )
  const now = Date.now()
  // 当前仍有效或仍在付费周期内的订阅；已结束的历史订阅见付款记录
  const currentSubscriptions = page.subscriptions.filter(
    (sub) =>
      ['active', 'trialing', 'past_due', 'paused'].includes(sub.status) ||
      (sub.currentPeriodEnd !== null && new Date(sub.currentPeriodEnd).getTime() > now),
  )
  const overlapping =
    page.subscriptions.filter(
      (sub) =>
        sub.currentPeriodEnd &&
        new Date(sub.currentPeriodEnd).getTime() > now &&
        ['active', 'trialing', 'canceled', 'expired', 'past_due'].includes(sub.status),
    ).length > 1
  const providerAvailable = (id: string) =>
    page.catalog.providers.some((p) => p.id === id && p.available)
  // 购买入口只用生效价格；是否显示按全部渠道判断，避免所选渠道无价格时入口整体消失
  const activePrices = page.catalog.prices.filter((price) => price.active && planOf(price.planId))
  const packPlans = page.catalog.plans.filter((plan) => plan.type === 'credit_pack')
  const requestedPack = packPlans.find((plan) => plan.key === pack)
  const purchasePrices = pack
    ? activePrices.filter((price) => price.planId === requestedPack?.id)
    : activePrices
  const availableProviders = availablePurchaseProviders(page.catalog.providers, purchasePrices)
  const provider = availableProviders.some((channel) => channel.id === selectedProvider)
    ? selectedProvider
    : (availableProviders[0]?.id ?? defaultProvider(page.catalog.providers, purchasePrices))
  const typeOf = (price: { planId: string }) => planOf(price.planId)?.type
  const providerPrices = activePrices.filter((price) => price.provider === provider)
  const planPrices = providerPrices.filter((price) => typeOf(price) === 'subscription')
  const hasPlanPrices = activePrices.some((price) => typeOf(price) === 'subscription')
  const providerPacks = (pack ? packPlans.filter((plan) => plan.key === pack) : packPlans).flatMap(
    (plan) => {
      const offers = providerPrices.filter((price) => price.planId === plan.id)
      const price = offers.find((offer) => offer.available) ?? offers[0]
      return price ? [{ plan, price }] : []
    },
  )
  const hasPackPrices = activePrices.some((price) => typeOf(price) === 'credit_pack')
  const intervalLabel = (interval: string | null) =>
    interval === 'year'
      ? ` ${m.billing_page_per_year()}`
      : interval === 'month'
        ? ` ${m.billing_page_per_month()}`
        : ''
  const priceLabel = (price: (typeof providerPrices)[number]) =>
    `${planOf(price.planId)?.name} · ${money(price.amount, price.currency)}${intervalLabel(price.interval)}${price.available ? '' : ` · ${m.billing_page_unavailable_suffix()}`}`
  const selected = planPrices.find((price) => price.id === priceId)
  const change = Boolean(selected) && renewing?.provider === 'stripe' && provider === 'stripe'
  const replacement = selected && !change ? renewing : undefined
  const currentInterval = page.catalog.prices.find(
    (price) => price.id === renewing?.planPriceId,
  )?.interval
  // 月付与年付互换由服务端安排在当前周期结束时生效，确认前先说明生效时间
  const intervalChange =
    change &&
    Boolean(selected?.interval && currentInterval) &&
    selected?.interval !== currentInterval
  const current = page.summary?.currentSubscription ?? null
  const currentHistory = page.subscriptions.find((sub) => sub.id === current?.id)
  const balanceSubscription = current
    ? {
        planCredits: currentHistory?.credits ?? null,
        interval: currentHistory?.price.interval ?? null,
        ending: ['ending', 'ended', 'paused'].includes(subscriptionStatus(current)),
        periodEnd: current.currentPeriodEnd,
      }
    : null
  const packExpiry = packExpiryDays(packPlans)
  const showPurchase = owner && activePrices.length > 0
  const entitlementPlan = entitlementPlanName(page.entitlements, page.catalog.plans)

  async function manage(subscriptionId: string, action: 'cancel' | 'resume' | 'portal' | 'change') {
    setBusy(true)
    setMessage('')
    try {
      // 请求挂起期间不让脚本分块失效触发的自动刷新打断（即使已离开本页）
      const result = await holdReloadDuring(() =>
        manageCustomerSubscription({
          data: {
            slug,
            subscriptionId,
            action,
            ...(action === 'change' ? { planPriceId: priceId } : {}),
          },
        }),
      )
      if (!mounted.current) return
      if (!result.ok) {
        setMessage(errorMessage(result.error))
        return
      }
      if ('url' in result.result && result.result.url) {
        window.location.assign(result.result.url)
        return
      }
      setMessage(
        result.result.status === 'scheduled'
          ? m.billing_change_scheduled()
          : m.billing_page_updated(),
      )
      await router.invalidate()
    } catch (error) {
      if (!mounted.current) return
      setMessage(sessionEndMessage(error, pageLocale) ?? m.billing_page_update_failed())
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  async function checkout(target: (typeof providerPrices)[number], replacing?: typeof renewing) {
    const replacingId = replacing && 'id' in replacing ? replacing.id : ''
    const key = `${slug}:${provider}:${target.id}:${replacingId}`
    if (intent.current?.key !== key) intent.current = { key, uuid: crypto.randomUUID() }
    setBusy(true)
    setMessage('')
    trackEvent('checkout_start', { plan: planOf(target.planId)?.key ?? '' })
    try {
      const idempotencyKey = intent.current.uuid
      // 请求挂起期间不让脚本分块失效触发的自动刷新打断（刷新会丢掉结账标识，重按会另建支付会话）
      const result = await holdReloadDuring(() =>
        checkoutCustomer({
          data: {
            slug,
            provider: target.provider,
            planPriceId: target.id,
            idempotencyKey,
            ...(replacingId
              ? { confirmSwitch: confirmed, expectedOldSubscriptionId: replacingId }
              : {}),
          },
        }),
      )
      if (!mounted.current) return
      if (result.ok) window.location.assign(result.result.url)
      else setMessage(errorMessage(result.error))
    } catch (error) {
      if (!mounted.current) return
      setMessage(sessionEndMessage(error, pageLocale) ?? m.billing_page_checkout_failed())
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const resumePackPurchase = useEffectEvent(() => {
    if (!pack || !takePackClick(pack)) return
    const target = providerPacks[0]?.price
    if (disabled || !target?.available) {
      setMessage(
        errorMessage(
          !owner
            ? 'BILLING_OWNER_REQUIRED'
            : page.readOnly
              ? 'WORKSPACE_READ_ONLY'
              : 'BILLING_PRICE_UNAVAILABLE',
        ),
      )
      return
    }
    void checkout(target)
  })
  useEffect(() => {
    if (ready && pack) resumePackPurchase()
  }, [ready, pack])

  async function submitPlan() {
    if (change && renewing && 'id' in renewing && renewing.id) {
      await manage(renewing.id, 'change')
      return
    }
    if (selected) await checkout(selected, replacement)
  }

  return (
    <div className="grid gap-8">
      <BillingPageTitle>
        <p className="text-muted-foreground">{m.billing_page_desc()}</p>
      </BillingPageTitle>

      {showPurchase && availableProviders.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Label htmlFor={providerId}>{m.billing_page_payment_method()}</Label>
          <Select
            value={provider}
            disabled={disabled}
            onValueChange={(value) => {
              setProvider(value)
              setPriceId('')
              setConfirmed(false)
              intent.current = null
            }}
          >
            <SelectTrigger
              id={providerId}
              className="w-full sm:w-56"
              placeholder={m.billing_page_payment_method()}
              valueLabel={providerName(provider)}
            />
            <SelectContent>
              {availableProviders.map((channel, index) => (
                <SelectItem key={channel.id} index={index} value={channel.id}>
                  {providerName(channel.id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {paymentsUnavailableNotice(owner, availableProviders) && (
        <p className="text-caption text-muted-foreground">
          {m.billing_page_payments_unavailable()}
        </p>
      )}

      {message && (
        <p role="status" className="rounded-lg border bg-card px-4 py-3">
          {message}
        </p>
      )}

      {sections.subscription && (
        <BillingSection
          id="subscriptions"
          title={m.billing_page_subscription()}
          aside={
            <span className="text-muted-foreground">
              {m.billing_page_current_plan({ plan: entitlementPlan })}
            </span>
          }
        >
          {currentSubscriptions.length === 0 ? (
            <FreePlanCard
              action={
                owner && hasPlanPrices ? (
                  <Button asChild className="mt-3 sm:mt-0">
                    <a href="#choose-plan">{m.billing_page_view_plans()}</a>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            currentSubscriptions.map((sub) => {
              const status = subscriptionStatus(sub)
              const price = sub.price
              const offered = page.catalog.prices.some((item) => item.id === sub.planPriceId)
              const ending = status === 'ending' || status === 'ended' || status === 'paused'
              return (
                <BillingCard
                  key={sub.id}
                  className="px-6 py-6 shadow-surface-2 md:flex md:items-center md:justify-between md:gap-6"
                >
                  <div className="grid gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-title">{sub.name}</h3>
                      <SubscriptionStatusBadge status={status} />
                    </div>
                    <p className="text-muted-foreground">
                      {[
                        `${money(price.amount, price.currency)}${intervalLabel(price.interval)}`,
                        providerName(sub.provider),
                        ending
                          ? m.billing_page_access_ends({
                              date: formatBillingDate(sub.currentPeriodEnd),
                            })
                          : m.billing_page_next_billing({
                              date: formatBillingDate(sub.currentPeriodEnd),
                            }),
                        !ending &&
                          sub.credits > 0 &&
                          m.billing_page_monthly_credits({ count: formatCredits(sub.credits) }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {owner && 'id' in sub && sub.id && status !== 'ended' && (
                    <div className="mt-3 flex flex-wrap gap-2 md:mt-0">
                      {(!sub.cancelAtPeriodEnd || offered) && (
                        <Button
                          variant="ghost"
                          disabled={disabled || !providerAvailable(sub.provider)}
                          onClick={() =>
                            void manage(sub.id, sub.cancelAtPeriodEnd ? 'resume' : 'cancel')
                          }
                        >
                          {sub.cancelAtPeriodEnd
                            ? m.billing_page_resume()
                            : m.billing_page_cancel()}
                        </Button>
                      )}
                      {offered && sub.provider === 'stripe' && (
                        <Button
                          variant="outline"
                          disabled={disabled || !providerAvailable('stripe')}
                          onClick={() => void manage(sub.id, 'portal')}
                        >
                          {m.billing_page_portal()}
                        </Button>
                      )}
                    </div>
                  )}
                </BillingCard>
              )
            })
          )}
          {overlapping && <p className="text-muted-foreground">{m.billing_page_overlap()}</p>}
          {owner && hasPlanPrices && (
            <BillingCard id="choose-plan" className="scroll-mt-6 gap-3">
              <h3 className="font-medium">{m.billing_page_choose_plan()}</h3>
              {planPrices.length === 0 ? (
                <p className="text-muted-foreground">{m.billing_page_no_plans_for_provider()}</p>
              ) : (
                <div className="grid gap-2">
                  <Label htmlFor={planId}>{m.billing_page_plan()}</Label>
                  <Select
                    value={selected ? priceId : ''}
                    disabled={disabled}
                    onValueChange={(value) => {
                      setPriceId(value)
                      setConfirmed(false)
                      intent.current = null
                    }}
                  >
                    <SelectTrigger
                      id={planId}
                      className="w-full"
                      placeholder={m.billing_page_plan_placeholder()}
                      valueLabel={selected ? priceLabel(selected) : undefined}
                    />
                    <SelectContent>
                      {planPrices.map((price, index) => (
                        <SelectItem
                          key={price.id}
                          index={index}
                          value={price.id}
                          disabled={!price.available}
                        >
                          {priceLabel(price)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {replacement && (
                // Label 包住 Checkbox：整行（触屏上行高 44）都可点（设计规范 §4 触控目标）
                <Label htmlFor={confirmId} className="items-start font-normal">
                  <Checkbox
                    id={confirmId}
                    disabled={disabled}
                    checked={confirmed}
                    onCheckedChange={(value) => setConfirmed(value === true)}
                  />
                  <span>
                    {m.billing_page_switch_confirm({
                      date: formatBillingDate(replacement.currentPeriodEnd),
                    })}
                  </span>
                </Label>
              )}
              {intervalChange && renewing && (
                <p className="text-muted-foreground">
                  {m.billing_change_interval_notice({
                    date: formatBillingDate(renewing.currentPeriodEnd),
                  })}
                </p>
              )}
              <Button
                className="justify-self-start"
                disabled={disabled || !selected?.available || Boolean(replacement && !confirmed)}
                onClick={() => void submitPlan()}
              >
                {change ? m.billing_page_change_plan() : m.billing_page_checkout()}
              </Button>
            </BillingCard>
          )}
        </BillingSection>
      )}

      {page.summary && (
        <CreditBalance
          summary={page.summary.credits}
          sections={sections}
          subscription={balanceSubscription}
          packExpiry={packExpiry}
          daily={dailyCredits}
          freeRows={{ signup: signupConfigured, daily: dailyConfigured }}
          packAction={
            showPurchase && hasPackPrices ? (
              <Button asChild size="sm" variant="outline" className="justify-self-start">
                <a href="#credit-packs">{m.billing_page_buy_pack_link()}</a>
              </Button>
            ) : undefined
          }
          footer={
            <Link
              to="/app/$slug/usage"
              params={{ slug }}
              className="inline-flex items-center gap-1 justify-self-start text-primary-text underline underline-offset-4"
            >
              {m.billing_page_usage_link()}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          }
        />
      )}

      {showPurchase && hasPackPrices && (
        <BillingSection
          id="credit-packs"
          title={m.billing_page_packs_title()}
          aside={
            <span className="text-caption text-muted-foreground">
              {m.billing_page_packs_desc()}
            </span>
          }
        >
          {providerPacks.length === 0 ? (
            <p className="text-muted-foreground">
              {pack ? m.billing_error_unavailable() : m.billing_page_no_packs_for_provider()}
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {providerPacks.map(({ plan, price }) => (
                <PackOption
                  key={plan.id}
                  plan={plan}
                  price={money(price.amount, price.currency)}
                  disabled={disabled || !price.available}
                  onBuy={() => void checkout(price)}
                />
              ))}
            </ul>
          )}
        </BillingSection>
      )}

      <RefundSection
        slug={slug}
        page={page.refundView}
        readOnly={page.readOnly}
        pendingPayments={page.refunds.filter((r) => r.status === 'pending').map((r) => r.paymentId)}
      />
      {owner && (
        <BillingSection id="payments" title={m.billing_page_history()}>
          <p className="text-muted-foreground">{m.billing_page_history_note()}</p>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-left">
              <thead className="border-b text-caption text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{m.billing_page_col_date()}</th>
                  <th className="px-3 py-2 font-medium">{m.billing_page_col_provider()}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {m.billing_page_col_amount()}
                  </th>
                  <th className="px-3 py-2 font-medium">{m.billing_page_col_status()}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {m.billing_page_col_refunded()}
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.payments.map((payment) => (
                  <tr key={payment.id} className="border-b last:border-b-0">
                    <td className="px-3 py-2">{formatBillingDate(payment.paidAt)}</td>
                    <td className="px-3 py-2">{providerName(payment.provider)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {money(payment.amount, payment.currency)}
                    </td>
                    <td className="px-3 py-2">{paymentStatusLabel(payment.status)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {money(payment.refundedAmount, payment.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {page.payments.length === 0 && (
              <p className="px-3 py-4 text-center text-muted-foreground">
                {m.billing_page_no_payments()}
              </p>
            )}
          </div>
          <h3 className="font-medium">{m.billing_page_refund_requests()}</h3>
          {page.refunds.map((refund) => (
            <p key={refund.id}>
              {formatBillingDate(refund.createdAt)} · {refundStatusLabel(refund.status)}
            </p>
          ))}
          {page.refunds.length === 0 && (
            <p className="text-muted-foreground">{m.billing_page_no_refunds()}</p>
          )}
        </BillingSection>
      )}
    </div>
  )
}

function errorMessage(code: string) {
  if (code === 'WORKSPACE_READ_ONLY') return m.billing_error_readonly()
  if (code === 'BILLING_OWNER_REQUIRED') return m.billing_error_owner()
  if (code === 'BILLING_PROVIDER_DISABLED' || code === 'BILLING_PRICE_UNAVAILABLE')
    return m.billing_error_unavailable()
  if (code === 'BILLING_SUBSCRIPTION_CHANGED' || code === 'BILLING_SWITCH_CONFIRMATION_REQUIRED')
    return m.billing_error_changed()
  return m.billing_error_unknown()
}
