import { m } from '../../paraglide/messages.js'
import { templateConfig } from '../../server/template-config.ts'
import { type FreeLaneRule, getQueueCopy } from '../memes/queue-copy.ts'

// 单独成小模块：定价路由的 head 要用它生成 FAQPage，路由 head 不拆分，引用整个定价页组件会把它带进所有页面的首屏脚本。

/**
 * 定价页常见问题：页面与 FAQPage 结构化数据共用。
 * 排队规则没确认（null 或未提供）时不列这一问：不能把默认规则当成已确认的购买权益承诺给访客
 */
export function pricingFaqItems(freeLaneRule?: FreeLaneRule | null | undefined) {
  return [
    ...(freeLaneRule
      ? [{ q: m.pricing_page_faq_1_q(), a: getQueueCopy(freeLaneRule), open: true }]
      : []),
    { q: m.pricing_page_faq_3_q(), a: m.pricing_page_faq_3_a(), open: false },
    { q: m.pricing_page_faq_4_q(), a: m.pricing_page_faq_4_a(), open: false },
    { q: m.pricing_page_faq_any_meme_q(), a: m.pricing_page_faq_any_meme_a(), open: false },
    { q: m.pricing_page_faq_videos_q(), a: m.pricing_page_faq_videos_a(), open: false },
    { q: m.pricing_page_faq_balance_q(), a: m.pricing_page_faq_balance_a(), open: false },
    { q: m.pricing_page_faq_expired_q(), a: m.pricing_page_faq_expired_a(), open: false },
    { q: m.pricing_page_faq_redo_q(), a: m.pricing_page_faq_redo_a(), open: false },
    { q: m.pricing_page_faq_blocked_q(), a: m.pricing_page_faq_blocked_a(), open: false },
    { q: m.pricing_page_faq_payment_q(), a: m.pricing_page_faq_payment_a(), open: false },
    {
      q: m.pricing_page_faq_card_q({ appName: templateConfig.app.name }),
      a: m.pricing_page_faq_card_a(),
      open: false,
    },
    { q: m.pricing_page_faq_delete_q(), a: m.pricing_page_faq_delete_a(), open: false },
  ]
}
