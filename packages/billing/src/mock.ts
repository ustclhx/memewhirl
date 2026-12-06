import { createHmac, timingSafeEqual } from 'node:crypto'
import { type Database, type JsonValue, type PaymentProviderId, purchase } from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import { and, eq } from 'drizzle-orm'
import { type PaymentProvider, type VerifiedWebhook, WebhookVerificationError } from './provider.ts'

const type = 'mock.payment.succeeded'
const signatureHeader = 'x-memewhirl-mock-signature'

function signature(secret: string, body: string) {
  return createHmac('sha256', secret).update('memewhirl/mock-payment/v1\0').update(body).digest()
}

/** 仅服务端给已由当前空间所有者确认的订单签名。客户端只提交订单号。 */
export function signMockPayment(
  order: { provider: PaymentProviderId; providerOrderId: string },
  secret: string,
) {
  if (!secret)
    throw new AppError('BILLING_UNAVAILABLE', 'Mock signing is unavailable', { status: 503 })
  const body = JSON.stringify({ type, provider: order.provider, orderId: order.providerOrderId })
  const hex = Array.from(signature(secret, body), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  return new Request(`https://billing.invalid/api/billing/webhooks/${order.provider}`, {
    method: 'POST',
    headers: { [signatureHeader]: hex },
    body,
  })
}

export function createMockAdapter(id: 'stripe' | 'paypal', db?: Database, secret?: string) {
  async function normalize(raw: JsonValue): Promise<VerifiedWebhook> {
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      raw.type !== type ||
      raw.provider !== id ||
      typeof raw.orderId !== 'string' ||
      !raw.orderId.startsWith('mock:checkout:')
    )
      throw new WebhookVerificationError('Invalid mock payment event')
    if (!db) throw new Error('Missing billing database')
    const [order] = await db
      .select()
      .from(purchase)
      .where(and(eq(purchase.provider, id), eq(purchase.providerOrderId, raw.orderId)))
    if (!order || !['pending', 'paid'].includes(order.status))
      throw new Error('Mock order unavailable')
    // 模拟支付在入账时成交。订单号决定唯一事件和付款，重复投递只产生一次入账。
    const occurredAt = order.paidAt ?? new Date()
    return {
      providerEventId: `mock:event:${order.id}`,
      type,
      events: [
        {
          type: 'payment.succeeded',
          simulated: true,
          provider: id,
          occurredAt,
          raw,
          payment: {
            kind: 'one_time',
            providerOrderId: order.providerOrderId,
            providerPaymentId: `mock:payment:${order.id}`,
            providerCustomerId: null,
            amount: order.amount,
            currency: order.currency,
            paidAt: occurredAt,
            refundedAmount: 0,
            period: null,
            status: 'succeeded',
            metadata: {
              userId: order.userId,
              workspaceId: order.workspaceId,
              planPriceId: order.planPriceId,
            },
            raw,
          },
        },
      ],
    }
  }

  async function unsupported(): Promise<never> {
    throw new AppError('BILLING_UNAVAILABLE', 'Mock checkout only supports credit packs', {
      status: 400,
    })
  }

  const provider: PaymentProvider = {
    id,
    simulated: true,
    capabilities: {
      portal: false,
      changePlan: false,
      refundsViaApi: false,
      merchantOfRecord: false,
    },
    async createCheckout(input) {
      if (input.mode !== 'one_time') return unsupported()
      const url = new URL(input.successUrl)
      const providerRef = `mock:${input.idempotencyKey}`
      url.searchParams.set('mockOrder', providerRef)
      return { url: url.toString(), providerRef }
    },
    async verifyWebhook(request, rawBody) {
      const header = request.headers.get(signatureHeader)
      if (
        !secret ||
        !header ||
        !/^[0-9a-f]{64}$/.test(header) ||
        !timingSafeEqual(Buffer.from(header, 'hex'), signature(secret, rawBody))
      )
        throw new WebhookVerificationError('Invalid mock payment signature')
      return normalize(JSON.parse(rawBody))
    },
    getOrder: unsupported,
    getPayment: unsupported,
    getSubscription: unsupported,
    cancelSubscription: unsupported,
    syncPlan: unsupported,
  }
  return { provider, normalize }
}
