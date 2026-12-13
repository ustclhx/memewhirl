import { Button } from '@memewhirl/ui'
import {
  createFileRoute,
  notFound as featureNotFound,
  Link,
  useNavigate,
} from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { TopbarPageTitle } from '../../../features/app-shell/bar.tsx'
import { sessionEndMessage } from '../../../features/auth/session-end.ts'
import { useMountedRef } from '../../../features/auth/use-mounted.ts'
import {
  confirmCustomerCheckout,
  getMockCheckout,
  payMockCheckout,
} from '../../../features/billing/customer.functions.ts'
import { PaymentStatus } from '../../../features/billing/payment-status.tsx'
import {
  checkoutKey,
  needsPayPalConfirm,
  receiptQuery,
} from '../../../features/billing/return-status.ts'
import { usePageLocale } from '../../../features/i18n/page-locale.ts'
import { holdReloadDuring } from '../../../features/routing/chunk-reload.ts'
import { compactSearch, optionalEnum, optionalString } from '../../../features/routing/search.ts'
import { documentTitle } from '../../../features/seo/document-title.ts'
import { m } from '../../../paraglide/messages.js'
import { templateConfig } from '../../../server/template-config.ts'

interface MockCheckoutData {
  input: { slug: string; provider: 'stripe' | 'paypal'; providerRef: string }
  order: Awaited<ReturnType<typeof getMockCheckout>>
}

export const Route = createFileRoute('/app/$slug/billing-return')({
  beforeLoad: () => {
    if (!templateConfig.billing.enabled) throw featureNotFound()
  },
  validateSearch: (search: Record<string, unknown>) =>
    compactSearch({
      provider: optionalEnum(search.provider, ['stripe', 'paypal', 'creem', 'paddle', 'polar']),
      token: optionalString(search.token, 255),
      subscription_id: optionalString(search.subscription_id, 255),
      providerRef: optionalString(search.providerRef, 255),
      mockOrder: optionalString(search.mockOrder, 255),
      canceled: optionalString(search.canceled),
    }),
  loaderDeps: ({ search }) => ({ mockOrder: search.mockOrder, provider: search.provider }),
  loader: async ({ deps, params }): Promise<MockCheckoutData | null> => {
    if (!deps.mockOrder) return null
    if (
      (deps.provider !== 'stripe' && deps.provider !== 'paypal') ||
      !templateConfig.billing.providers.includes(deps.provider)
    )
      throw featureNotFound()
    const data: MockCheckoutData['input'] = {
      slug: params.slug,
      provider: deps.provider,
      providerRef: deps.mockOrder,
    }
    return { input: data, order: await getMockCheckout({ data }) }
  },
  head: () => ({ meta: [{ title: documentTitle(m.billing_return_title()) }] }),
  component: BillingReturnPage,
  // 侧边栏布局下本页没有导航项：顶部条标题由路由声明，服务端首屏即输出（设计规范 §6）
  staticData: { shellPageTitle: () => m.billing_return_title() },
})
function BillingReturnPage() {
  const mock = Route.useLoaderData()
  const search = Route.useSearch()
  const { slug } = Route.useParams()
  // 同一路由换了一笔结账时整页重新挂载：到账、确认与提示状态都不沿用上一笔
  return mock ? <MockCheckout {...mock} /> : <BillingReturn key={checkoutKey(slug, search)} />
}

function MockCheckout({ input, order }: MockCheckoutData) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const pageLocale = usePageLocale()
  const mounted = useMountedRef()
  async function pay() {
    setBusy(true)
    setError('')
    try {
      // 模拟付款同样是写请求：挂起期间不让脚本分块失效触发的自动刷新打断
      const result = await holdReloadDuring(() => payMockCheckout({ data: input }))
      if (!mounted.current) return
      if (!result.ok) {
        setError(
          result.error === 'BILLING_PRICE_UNAVAILABLE'
            ? m.billing_mock_offer_unavailable()
            : m.billing_return_confirm_failed(),
        )
        return
      }
      await navigate({ to: '/app/$slug/billing', params: { slug: input.slug } })
    } catch (error) {
      if (!mounted.current) return
      setError(sessionEndMessage(error, pageLocale) ?? m.billing_return_confirm_failed())
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <div className="grid gap-4">
      <TopbarPageTitle>{m.billing_return_title()}</TopbarPageTitle>
      <p>
        {new Intl.NumberFormat('en-US', { style: 'currency', currency: order.currency }).format(
          order.amount / 100,
        )}
      </p>
      <p>{order.paid ? m.billing_mock_paid() : m.billing_mock_notice()}</p>
      <div className="flex flex-wrap gap-2">
        {!order.paid && (
          <Button disabled={!ready || busy} onClick={() => void pay()}>
            {m.billing_mock_pay()}
          </Button>
        )}
        <Button asChild variant="outline">
          <Link to="/app/$slug/billing" params={{ slug: input.slug }}>
            {order.paid ? m.billing_return_back() : m.common_cancel()}
          </Link>
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

function BillingReturn() {
  const search = Route.useSearch()
  const { slug } = Route.useParams()
  const pageLocale = usePageLocale()
  const mounted = useMountedRef()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => setReady(true), [])
  const providerRef = search.providerRef ?? search.token
  // PayPal 订阅回跳也携带 token，但只有一次性订单需要 capture；未启用 PayPal 时不提供确认（服务端也会拒绝）。
  const canConfirm =
    needsPayPalConfirm(search) && templateConfig.billing.providers.includes('paypal')
  // PayPal 停用时没有确认按钮：已入账的历史订单照常按订单号查到账，不停在等待
  const query = receiptQuery(slug, search, confirmed || !canConfirm)
  async function confirm() {
    if (!canConfirm || !search.provider || !providerRef) return
    setBusy(true)
    try {
      // 请求挂起期间不让脚本分块失效触发的自动刷新打断（即使已点「返回账单」离开本页）
      const provider = search.provider
      const result = await holdReloadDuring(() =>
        confirmCustomerCheckout({ data: { slug, provider, providerRef } }),
      )
      if (!mounted.current) return
      setConfirmed(result.ok)
      setMessage(
        result.ok ? m.billing_return_confirm_submitted() : m.billing_return_confirm_rejected(),
      )
    } catch (error) {
      if (!mounted.current) return
      setMessage(sessionEndMessage(error, pageLocale) ?? m.billing_return_confirm_failed())
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <div className="grid gap-4">
      {/* 侧边栏布局下标题在顶部条 h1（staticData.shellPageTitle），顶部布局下这里是页面 h1（设计规范 §6） */}
      <TopbarPageTitle>{m.billing_return_title()}</TopbarPageTitle>
      {search.canceled === 'true' ? (
        <p>{m.billing_return_canceled()}</p>
      ) : query ? (
        <PaymentStatus query={query} supportEmail={templateConfig.app.supportEmail} />
      ) : (
        <p>{m.billing_return_pending()}</p>
      )}
      {canConfirm && (
        <Button disabled={!ready || busy || confirmed} onClick={() => void confirm()}>
          {m.billing_return_confirm()}
        </Button>
      )}
      {message && <p role="status">{message}</p>}
      <Link to="/app/$slug/billing" params={{ slug }} className="underline">
        {m.billing_return_back()}
      </Link>
    </div>
  )
}
