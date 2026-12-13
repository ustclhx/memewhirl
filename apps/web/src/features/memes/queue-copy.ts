import { getLocale } from '../../paraglide/runtime.js'

const queueCopy = {
  has_valid_payment: {
    en: "Buy any credit pack and your future videos skip the free line. Fully refunded or charged-back purchases don't count.",
    zh: '买过任意一个积分包，以后生成的视频都优先排队。已全额退款或被拒付的订单不算。',
  },
  no_purchased_credits_in_hold: {
    en: 'Videos made with purchased credits skip the free line.',
    zh: '只有用到购买积分的视频才会优先排队。',
  },
}

export type FreeLaneRule = keyof typeof queueCopy

export function resolveFreeLaneRule(rule?: unknown): FreeLaneRule {
  return rule === 'no_purchased_credits_in_hold' ? rule : 'has_valid_payment'
}

export function getQueueCopy(rule?: unknown, locale: string = getLocale()): string {
  return queueCopy[resolveFreeLaneRule(rule)][locale === 'zh' ? 'zh' : 'en']
}
