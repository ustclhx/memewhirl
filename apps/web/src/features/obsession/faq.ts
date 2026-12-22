import { m } from '../../paraglide/messages.js'

// 常见问题：页面与路由 head 的 FAQPage 用同一份问答（openspec add-obsession-animation design D5）
export function obsessionFaq(): { q: string; a: string }[] {
  return [
    { q: m.obsession_faq_signin_q(), a: m.obsession_faq_signin_a() },
    { q: m.obsession_faq_free_q(), a: m.obsession_faq_free_a() },
    { q: m.obsession_faq_upload_q(), a: m.obsession_faq_upload_a() },
    { q: m.obsession_faq_privacy_q(), a: m.obsession_faq_privacy_a() },
    { q: m.obsession_faq_sound_q(), a: m.obsession_faq_sound_a() },
    { q: m.obsession_faq_loop_q(), a: m.obsession_faq_loop_a() },
    { q: m.obsession_faq_background_q(), a: m.obsession_faq_background_a() },
    { q: m.obsession_faq_credits_q(), a: m.obsession_faq_credits_a() },
    { q: m.obsession_faq_watermark_q(), a: m.obsession_faq_watermark_a() },
    { q: m.obsession_faq_browser_q(), a: m.obsession_faq_browser_a() },
  ]
}
