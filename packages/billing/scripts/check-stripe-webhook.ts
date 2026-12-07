#!/usr/bin/env -S node --experimental-strip-types
import { redactConsoleOutput } from '@memewhirl/shared'
import { isMain } from '../../../scripts/lib/is-main.mjs'
import { STRIPE_API_VERSION } from '../src/stripe/client.ts'

/**
 * 只读核对 Stripe 通知端点与密钥读权限（pnpm billing:check-stripe-webhook）：开收款前、换端点或换签名密钥后各跑一次。
 * 网站只认代码锁定的 STRIPE_API_VERSION 生成的事件，端点版本不一致时每条付款通知都被拒收（HTTP 500）、积分不到账。
 * Stripe 后台新建端点只能选账户默认等少数版本，锁定版本常常要用接口建（docs/05-billing.md §9）。
 * 读 STRIPE_SECRET_KEY（受限密钥需 Webhook Endpoints 读）与 APP_URL，只读不写；有问题时逐条打印并以 1 退出。
 */
export const STRIPE_WEBHOOK_PATH = '/api/billing/webhooks/stripe'

/** 网站处理的事件（docs/05-billing.md §2）；端点少订一个，对应的入账、退款或争议就不会到达。 */
export const REQUIRED_STRIPE_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
  'charge.dispute.created',
] as const

export interface StripeWebhookEndpointView {
  readonly id: string
  readonly url: string
  readonly status: string
  readonly livemode: boolean
  readonly api_version: string | null
  readonly enabled_events: readonly string[]
}

export function stripeWebhookProblems(
  endpoints: readonly StripeWebhookEndpointView[],
  appUrl: string,
  apiVersion: string = STRIPE_API_VERSION,
): string[] {
  // 测试模式密钥只列出测试端点，同一网址的测试端点不能代替正式端点
  if (endpoints.some((endpoint) => !endpoint.livemode))
    return ['Stripe returned test-mode endpoints: use the live-mode key (sk_live_/rk_live_)']
  const url = new URL(STRIPE_WEBHOOK_PATH, appUrl).href
  const enabled = endpoints.filter(
    (endpoint) => endpoint.url === url && endpoint.status === 'enabled',
  )
  if (enabled.length === 0) return [`No enabled Stripe webhook endpoint for ${url}`]
  const problems: string[] = []
  if (enabled.length > 1)
    problems.push(
      `${enabled.length} enabled endpoints for ${url} (${enabled.map((e) => e.id).join(', ')}): keep one, disable the others`,
    )
  for (const endpoint of enabled) {
    if (endpoint.api_version !== apiVersion)
      problems.push(
        `${endpoint.id}: API version ${endpoint.api_version ?? '(account default)'} must be ${apiVersion}; create a new endpoint with api_version=${apiVersion} via the API, switch STRIPE_WEBHOOK_SECRET, then disable this one`,
      )
    const events = new Set(endpoint.enabled_events)
    const missing = events.has('*')
      ? []
      : REQUIRED_STRIPE_EVENTS.filter((event) => !events.has(event))
    if (missing.length) problems.push(`${endpoint.id}: missing events ${missing.join(', ')}`)
  }
  return problems
}

/**
 * 网站处理付款、退款、争议时会读的 Stripe 资源（packages/billing/src/stripe/snapshots.ts、adapter.ts、operations.ts）。
 * 受限密钥缺读权限时付款通知处理失败、积分不到账；逐项用 limit=1 的只读请求探测。写权限无法无副作用地探测，不在此列。
 */
export const STRIPE_READ_PROBES = [
  { path: 'checkout/sessions', resource: 'Checkout Sessions' },
  { path: 'payment_intents', resource: 'Payment Intents' },
  { path: 'charges', resource: 'Charges' },
  { path: 'refunds', resource: 'Refunds' },
  { path: 'disputes', resource: 'Disputes' },
  { path: 'invoices', resource: 'Invoices' },
  { path: 'invoice_payments', resource: 'Invoices (invoice payments)' },
  { path: 'customers', resource: 'Customers' },
  { path: 'prices', resource: 'Prices' },
  { path: 'events', resource: 'Events' },
] as const

export interface StripeProbeResult {
  readonly resource: string
  readonly status: number
  readonly message?: string
}

export function stripeKeyProblems(results: readonly StripeProbeResult[]): string[] {
  return results
    .filter((result) => result.status !== 200)
    .map((result) =>
      result.status === 401 || result.status === 403
        ? `Stripe key cannot read ${result.resource}: grant ${result.resource} Read on the restricted key`
        : `Stripe read check for ${result.resource} failed (${result.status}): ${result.message ?? 'unknown error'}`,
    )
}

async function main() {
  redactConsoleOutput()
  const secretKey = process.env.STRIPE_SECRET_KEY
  const appUrl = process.env.APP_URL
  if (!secretKey || !appUrl) throw new Error('STRIPE_SECRET_KEY and APP_URL are required')
  if (!/^(sk|rk)_live_/.test(secretKey)) throw new Error('A live-mode Stripe key is required')
  const response = await fetch('https://api.stripe.com/v1/webhook_endpoints?limit=100', {
    headers: { authorization: `Bearer ${secretKey}` },
  })
  const body = (await response.json()) as {
    data?: StripeWebhookEndpointView[]
    has_more?: boolean
    error?: { message?: string }
  }
  if (!response.ok || !body.data)
    throw new Error(
      `Stripe webhook endpoint list failed: ${body.error?.message ?? response.status}`,
    )
  // 一页 100 个仍未读完时不下结论，避免漏看后面的重复端点
  if (body.has_more)
    throw new Error('More than 100 Stripe webhook endpoints: clean up unused endpoints first')
  const probes: StripeProbeResult[] = []
  for (const probe of STRIPE_READ_PROBES) {
    const res = await fetch(`https://api.stripe.com/v1/${probe.path}?limit=1`, {
      headers: { authorization: `Bearer ${secretKey}` },
    })
    const json = (await res.json()) as { error?: { message?: string } }
    probes.push({ resource: probe.resource, status: res.status, message: json.error?.message })
  }
  const problems = [...stripeWebhookProblems(body.data, appUrl), ...stripeKeyProblems(probes)]
  if (problems.length) {
    for (const problem of problems) console.error(problem)
    process.exitCode = 1
    return
  }
  console.log(`Stripe webhook endpoint and key read permissions OK (${STRIPE_API_VERSION})`)
}

if (isMain(import.meta.url)) await main()
