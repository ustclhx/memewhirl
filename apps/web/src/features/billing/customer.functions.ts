import {
  cancelSubscription,
  changePlan,
  confirmCheckout,
  createCheckout,
  createPaymentRuntime,
  getOwnedMockCheckout,
  getPortalUrl,
  isCreditPackOffer,
  resumeSubscription,
  signMockPayment,
  signupBonusAmount,
} from '@memewhirl/billing'
import type { Database } from '@memewhirl/db'
import { requireCapability } from '@memewhirl/platform'
import { AppError } from '@memewhirl/shared'
import { log } from '@memewhirl/shared/log'
import { createServerFn } from '@tanstack/react-start'
import { setResponseStatus } from '@tanstack/react-start/server'
import { z } from 'zod'
import { withBilling, withCredits } from '../../server/feature-gates.ts'
import { withRealSession, withWorkspace } from '../../server/middleware.ts'
import { getWebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'
import {
  checkoutReceived,
  creditPageSchema,
  customerBilling,
  customerCatalog,
  customerUsage,
} from './customer-data.ts'
import { readinessOrClosed } from './payment-readiness.server.ts'
import { handleBillingWebhook } from './webhook-http.ts'

const workspace = z.object({ slug: z.string().min(1).max(64) })
const provider = z.enum(['stripe', 'paypal', 'creem', 'paddle', 'polar'])
function paymentRuntime(db: Database) {
  return createPaymentRuntime(getWebRuntime().config, templateConfig.billing.providers, {
    appId: templateConfig.billing.appId,
    cache: getWebRuntime().cache,
    db,
  })
}
function runtime(db: Database) {
  try {
    return paymentRuntime(db)
  } catch (error) {
    if (error instanceof AppError && error.status === 503) setResponseStatus(503)
    throw error
  }
}
function service(db: Database) {
  return {
    db,
    providers: runtime(db).providers,
    enabledProviders: templateConfig.billing.providers,
    allowsOffer: isCreditPackOffer,
  }
}
function returnUrl(slug: string, id: string, canceled = false) {
  const url = new URL(
    `/app/${encodeURIComponent(slug)}/billing-return`,
    getWebRuntime().config.APP_URL,
  )
  url.searchParams.set('provider', id)
  if (canceled) url.searchParams.set('canceled', 'true')
  // Stripe 把 {CHECKOUT_SESSION_ID} 换成本次结账编号，回跳页据此只查这一笔是否入账（花括号不能被编码）
  else if (id === 'stripe') return `${url.toString()}&providerRef={CHECKOUT_SESSION_ID}`
  return url.toString()
}
async function safe<T>(readOnly: boolean, action: () => Promise<T>) {
  try {
    if (readOnly)
      throw new AppError('WORKSPACE_READ_ONLY', 'Workspace is read-only', { status: 403 })
    return { ok: true as const, result: await action() }
  } catch (error) {
    if (error instanceof AppError && error.status === 503) setResponseStatus(503)
    // 非业务错误（服务商拒绝、网络等）对用户只显示 BILLING_UNAVAILABLE，原因需留在日志中排查
    if (!(error instanceof AppError) || error.status >= 500)
      log.error('billing.action_failed', { error })
    return {
      ok: false as const,
      error: error instanceof AppError ? error.code : 'BILLING_UNAVAILABLE',
    }
  }
}
export const getPublicPricing = createServerFn({ method: 'GET' })
  .middleware([withBilling])
  .handler(() => {
    const db = getWebRuntime().db
    return customerCatalog(
      db,
      readinessOrClosed(() => paymentRuntime(db)),
    )
  })
export const getCustomerBilling = createServerFn({ method: 'GET' })
  .middleware([withBilling, withWorkspace])
  .inputValidator(workspace)
  .handler(async ({ context }) => ({
    ...(await customerBilling(
      context.db,
      context.workspace.id,
      context.member.role,
      templateConfig.billing.pastDueGraceDays,
    )),
    catalog: await customerCatalog(
      context.db,
      readinessOrClosed(() => paymentRuntime(context.db)),
    ),
    signupConfigured:
      templateConfig.credits.enabled &&
      (await signupBonusAmount(context.db, templateConfig.billing)) > 0,
    role: context.member.role,
    readOnly: context.workspaceReadOnly,
  }))
export const getCustomerUsage = createServerFn({ method: 'GET' })
  .middleware([withCredits, withWorkspace])
  .inputValidator(
    workspace.extend({
      ...creditPageSchema.shape,
      kind: z.enum(['ledger', 'batches']).default('ledger'),
    }),
  )
  .handler(({ context, data }) =>
    customerUsage(
      context.db,
      context.workspace.id,
      context.user.id,
      context.member.role,
      { limit: data.limit, ...(data.cursor ? { cursor: data.cursor } : {}) },
      data.kind,
    ),
  )
export const checkoutCustomer = createServerFn({ method: 'POST' })
  .middleware([withBilling, withWorkspace, withRealSession])
  .inputValidator(
    workspace.extend({
      provider,
      planPriceId: z.uuid(),
      idempotencyKey: z.uuid(),
      confirmSwitch: z.boolean().optional(),
      expectedOldSubscriptionId: z.uuid().optional(),
    }),
  )
  .handler(({ context, data }) =>
    safe(context.workspaceReadOnly, async () => {
      const result = await createCheckout(service(context.db), {
        ip: getWebRuntime().requestMeta.clientIp,
        provider: data.provider,
        planPriceId: data.planPriceId,
        idempotencyKey: data.idempotencyKey,
        ...(data.confirmSwitch === undefined ? {} : { confirmSwitch: data.confirmSwitch }),
        ...(data.expectedOldSubscriptionId
          ? { expectedOldSubscriptionId: data.expectedOldSubscriptionId }
          : {}),
        workspaceId: context.workspace.id,
        userId: context.user.id,
        successUrl: returnUrl(context.workspace.slug, data.provider),
        cancelUrl: returnUrl(context.workspace.slug, data.provider, true),
      })
      return { url: result.url }
    }),
  )
export const manageCustomerSubscription = createServerFn({ method: 'POST' })
  .middleware([withBilling, withWorkspace, withRealSession])
  .inputValidator(
    workspace.extend({
      subscriptionId: z.uuid(),
      action: z.enum(['cancel', 'resume', 'portal', 'change']),
      planPriceId: z.uuid().optional(),
    }),
  )
  .handler(({ context, data }) =>
    safe(context.workspaceReadOnly, async () => {
      const ctx = service(context.db)
      const input = {
        ip: getWebRuntime().requestMeta.clientIp,
        subscriptionId: data.subscriptionId,
        workspaceId: context.workspace.id,
        userId: context.user.id,
      }
      if (data.action === 'portal')
        return {
          status: 'portal',
          url: await getPortalUrl(ctx, {
            ...input,
            returnUrl: new URL(
              `/app/${encodeURIComponent(context.workspace.slug)}/billing`,
              getWebRuntime().config.APP_URL,
            ).toString(),
          }),
        }
      if (data.action === 'change') {
        if (!data.planPriceId) throw new AppError('BILLING_PRICE_UNAVAILABLE', 'Choose a plan')
        return changePlan(ctx, { ...input, planPriceId: data.planPriceId })
      }
      if (data.action === 'cancel') await cancelSubscription(ctx, input)
      else await resumeSubscription(ctx, input)
      return { status: 'updated' }
    }),
  )
/** 付款回跳页查询这一笔是否已入账：只按本空间、平台与结账或订阅编号查，只返回是否到账；团队成员也能查 */
export const getCheckoutReceipt = createServerFn({ method: 'GET' })
  .middleware([withBilling, withWorkspace])
  .inputValidator(
    // Stripe 只收结账编号；PayPal 收订单（token）或订阅编号
    z.discriminatedUnion('provider', [
      workspace.extend({ provider: z.literal('stripe'), providerRef: z.string().min(1).max(255) }),
      workspace.extend({
        provider: z.literal('paypal'),
        providerRef: z.string().min(1).max(255).optional(),
        subscriptionId: z.string().min(1).max(255).optional(),
      }),
    ]),
  )
  .handler(async ({ context, data }) => ({
    received: await checkoutReceived(
      context.db,
      context.workspace.id,
      data.provider === 'stripe'
        ? { provider: 'stripe', providerRef: data.providerRef }
        : {
            provider: 'paypal',
            ...(data.providerRef ? { providerRef: data.providerRef } : {}),
            ...(data.subscriptionId ? { subscriptionId: data.subscriptionId } : {}),
          },
    ),
  }))
export const confirmCustomerCheckout = createServerFn({ method: 'POST' })
  .middleware([withBilling, withWorkspace, withRealSession])
  .inputValidator(workspace.extend({ provider, providerRef: z.string().min(1).max(255) }))
  .handler(({ context, data }) =>
    safe(context.workspaceReadOnly, async () => {
      await confirmCheckout(service(context.db), {
        provider: data.provider,
        providerRef: data.providerRef,
        workspaceId: context.workspace.id,
        userId: context.user.id,
      })
      return { status: 'awaiting_payment' }
    }),
  )

const mockCheckoutInput = workspace
  .extend({
    provider: z.enum(['stripe', 'paypal']),
    providerRef: z.string().min(1).max(255),
  })
  .strict()

export const getMockCheckout = createServerFn({ method: 'GET' })
  .middleware([withBilling, withWorkspace, withRealSession])
  .inputValidator(mockCheckoutInput)
  .handler(async ({ context, data }) => {
    const order = await getOwnedMockCheckout(service(context.db), {
      ...data,
      workspaceId: context.workspace.id,
      userId: context.user.id,
    })
    return { amount: order.amount, currency: order.currency, paid: order.status === 'paid' }
  })

export const payMockCheckout = createServerFn({ method: 'POST' })
  .middleware([withBilling, withWorkspace, withRealSession])
  .inputValidator(mockCheckoutInput)
  .handler(({ context, data }) =>
    safe(context.workspaceReadOnly, async () => {
      const web = getWebRuntime()
      const ctx = service(context.db)
      const input = { ...data, workspaceId: context.workspace.id, userId: context.user.id }
      const order = await getOwnedMockCheckout(ctx, input)
      if (order.status === 'paid') return { paid: true }
      const request = signMockPayment(order, web.config.BETTER_AUTH_SECRET)
      const response = await handleBillingWebhook(request, data.provider, {
        db: context.db,
        providers: ctx.providers,
        queue: requireCapability(web.eventsQueue, 'Events queue'),
        subscriptionCreditGraceHours: templateConfig.billing.subscriptionCreditGraceHours,
      })
      if (response.status === 409)
        throw new AppError(
          'BILLING_PRICE_UNAVAILABLE',
          'This credit pack or price is no longer available',
          { status: 409 },
        )
      // 服务商回调也会确认收到不可重试错误。收银页只在付款真正提交后显示成功。
      if (!response.ok || (await getOwnedMockCheckout(ctx, input)).status !== 'paid')
        throw new AppError('BILLING_UNAVAILABLE', 'Payment could not be completed', { status: 503 })
      return { paid: true }
    }),
  )
