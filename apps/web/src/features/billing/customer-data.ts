import type { PaymentProviderId } from '@memewhirl/billing'
import {
  type CreditPageInput,
  getCreditBalance,
  getCreditBatches,
  getCreditLedger,
  getCreditSummary,
} from '@memewhirl/credits'
import {
  type Database,
  payment,
  plan,
  planPrice,
  purchase,
  refundRequest,
  scoped,
  subscription,
} from '@memewhirl/db'
import { getEntitlements } from '@memewhirl/entitlements'
import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { readCreditPackCatalog } from './catalog.ts'
import { creditSource, ledgerDetail } from './ledger-detail.ts'
import { billingSubscriptionSummary } from './summary.ts'

export const creditPageSchema = z.object({
  limit: z.number().int().min(1).max(100).default(25),
  cursor: z
    .object({
      createdAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/)
        .refine((value) => Number.isFinite(Date.parse(value))),
      id: z.uuid(),
    })
    .optional(),
})

export async function customerCatalog(
  db: Database,
  readiness: { id: string; available: boolean; simulated?: boolean }[],
) {
  const catalog = await readCreditPackCatalog(
    db,
    (id) => readiness.find((channel) => channel.id === id)?.simulated === true,
  )
  return {
    ...catalog,
    prices: catalog.prices.map((price) => ({
      ...price,
      available:
        price.available &&
        readiness.some((channel) => channel.id === price.provider && channel.available),
    })),
    providers: readiness,
  }
}

export async function customerBilling(
  db: Database,
  workspaceId: string,
  role: string,
  pastDueGraceDays: number,
) {
  const entitlements = await getEntitlements(db, workspaceId, { pastDueGraceDays })
  const credits =
    role === 'owner' || role === 'admin' ? await getCreditBalance(db, workspaceId) : null
  const scope = scoped(db, workspaceId)
  const subscriptionFields = {
    id: subscription.id,
    provider: subscription.provider,
    planPriceId: subscription.planPriceId,
    name: plan.name,
    credits: plan.credits,
    price: { amount: planPrice.amount, currency: planPrice.currency, interval: planPrice.interval },
    plan: { key: plan.key, sort: plan.sort, features: plan.features },
    pastDueSince: subscription.pastDueSince,
    status: subscription.status,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
  }
  const history = await scope
    .select(subscription, { fields: subscriptionFields })
    .innerJoin(plan, eq(subscription.planId, plan.id))
    .innerJoin(planPrice, eq(subscription.planPriceId, planPrice.id))
    .orderBy(desc(subscription.createdAt))
    .limit(50)
  const currentSubscriptions =
    role === 'owner' || role === 'admin'
      ? await scope
          .select(subscription, {
            fields: subscriptionFields,
            where: sql`(${subscription.status} in ('active', 'trialing', 'past_due')
              or ${subscription.currentPeriodEnd} > now())`,
          })
          .innerJoin(plan, eq(subscription.planId, plan.id))
          .innerJoin(planPrice, eq(subscription.planPriceId, planPrice.id))
          .orderBy(desc(subscription.createdAt))
      : []
  const summary =
    role === 'owner' || role === 'admin'
      ? {
          ...billingSubscriptionSummary(currentSubscriptions, { pastDueGraceDays }),
          credits: await getCreditSummary(db, workspaceId),
        }
      : null
  const subscriptions = history.map(({ plan: _plan, pastDueSince: _pastDueSince, ...sub }) => sub)
  if (role !== 'owner')
    return {
      entitlements,
      summary,
      credits,
      subscriptions,
      payments: [],
      refunds: [],
    }
  const [payments, refunds] = await Promise.all([
    scope
      .select(payment, {
        fields: {
          id: payment.id,
          provider: payment.provider,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          refundedAmount: payment.refundedAmount,
          paidAt: payment.paidAt,
        },
      })
      .orderBy(desc(payment.paidAt))
      .limit(50),
    scope
      .select(refundRequest, {
        fields: {
          id: refundRequest.id,
          paymentId: refundRequest.paymentId,
          status: refundRequest.status,
          createdAt: refundRequest.createdAt,
        },
      })
      .orderBy(desc(refundRequest.createdAt))
      .limit(50),
  ])
  return { entitlements, summary, credits, subscriptions, payments, refunds }
}

export async function customerUsage(
  db: Database,
  workspaceId: string,
  userId: string,
  role: string,
  input: CreditPageInput,
  kind: 'ledger' | 'batches',
) {
  const manager = role === 'owner' || role === 'admin'
  const ledger = await getCreditLedger(db, workspaceId, {
    ...(kind === 'ledger' ? input : { limit: input.limit ?? 25 }),
    ...(manager ? {} : { userId }),
  })
  const safeLedger = {
    ...ledger,
    // 只返回页面需要的说明（ledger-detail.ts），不返回内部引用编号与批次编号
    items: ledger.items.map(({ id, type, delta, refType, createdAt }) => ({
      id,
      type,
      delta,
      detail: ledgerDetail(refType),
      createdAt,
    })),
  }
  const [balance, batches] = manager
    ? await Promise.all([
        getCreditBalance(db, workspaceId),
        getCreditBatches(
          db,
          workspaceId,
          kind === 'batches' ? input : { limit: input.limit ?? 25 },
        ),
      ])
    : [null, null]
  return {
    ledger: safeLedger,
    balance,
    batches: batches
      ? {
          ...batches,
          items: batches.items.map(({ source, amount, remaining, status, expiresAt }) => ({
            source: creditSource(source),
            amount,
            remaining,
            status,
            expiresAt,
          })),
        }
      : null,
  }
}

/** 本空间某次结账（平台订单或结账编号）是否已入账；退款后仍算到过账 */
export async function checkoutReceived(
  db: Database,
  workspaceId: string,
  provider: PaymentProviderId,
  providerRef: string,
) {
  const [row] = await scoped(db, workspaceId).select(purchase, {
    fields: { status: purchase.status },
    where: sql`${purchase.provider} = ${provider} and ${purchase.providerOrderId} = ${providerRef}`,
  })
  return row?.status === 'paid' || row?.status === 'refunded'
}
