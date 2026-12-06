import type { createPaymentRuntime } from '@memewhirl/billing'
import { AppError } from '@memewhirl/shared'
import { templateConfig } from '../../server/template-config.ts'

type Readiness = ReturnType<typeof createPaymentRuntime>['readiness']

/**
 * 读页面用的支付渠道状态：支付未配置（生产收款关闭时不设 PAYMENT_MODE）或配置无效时，
 * 所有渠道按不可用返回，页面照常显示并关闭购买入口；结账、回调和退款仍按 503 拒绝。
 */
export function readinessOrClosed(read: () => Readiness): Readiness {
  try {
    return read()
  } catch (error) {
    if (!(error instanceof AppError) || error.status !== 503) throw error
    return templateConfig.billing.providers.map((id) => ({ id, available: false }))
  }
}
