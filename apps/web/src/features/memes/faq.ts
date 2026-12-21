import { m } from '../../paraglide/messages.js'
import type { LandingMeme, MemeId } from './types.ts'

// 梗落地页常见问题：梗配置里的原有问答在前，新增问答走消息键接在后面。页面与路由 head 的 FAQPage 都用 memeFaq，
// 两边同一份问答。不放进梗配置：梗配置也被构建插件（分享图、站点地图）在 Node 里读取，那时消息模块还没编译。

/** 被拦截的图片：Dance、Hug、Head Bop 三页同一条问答 */
const blocked = () => ({ q: m.memes_faq_blocked_q(), a: m.memes_faq_blocked_a() })

const extra: Readonly<Record<MemeId, () => { q: string; a: string }[]>> = {
  dance: () => [
    { q: m.memes_faq_dance_1_q(), a: m.memes_faq_dance_1_a() },
    { q: m.memes_faq_dance_2_q(), a: m.memes_faq_dance_2_a() },
    { q: m.memes_faq_dance_3_q(), a: m.memes_faq_dance_3_a() },
    { q: m.memes_faq_dance_4_q(), a: m.memes_faq_dance_4_a() },
    { q: m.memes_faq_dance_5_q(), a: m.memes_faq_dance_5_a() },
    { q: m.memes_faq_dance_6_q(), a: m.memes_faq_dance_6_a() },
    blocked(),
    { q: m.memes_faq_dance_7_q(), a: m.memes_faq_dance_7_a() },
  ],
  hug: () => [
    { q: m.memes_faq_hug_1_q(), a: m.memes_faq_hug_1_a() },
    { q: m.memes_faq_hug_2_q(), a: m.memes_faq_hug_2_a() },
    { q: m.memes_faq_hug_3_q(), a: m.memes_faq_hug_3_a() },
    blocked(),
    { q: m.memes_faq_hug_4_q(), a: m.memes_faq_hug_4_a() },
    { q: m.memes_faq_hug_5_q(), a: m.memes_faq_hug_5_a() },
    { q: m.memes_faq_hug_6_q(), a: m.memes_faq_hug_6_a() },
    { q: m.memes_faq_hug_7_q(), a: m.memes_faq_hug_7_a() },
  ],
  sway: () => [
    { q: m.memes_faq_sway_1_q(), a: m.memes_faq_sway_1_a() },
    { q: m.memes_faq_sway_2_q(), a: m.memes_faq_sway_2_a() },
    { q: m.memes_faq_sway_3_q(), a: m.memes_faq_sway_3_a() },
    { q: m.memes_faq_sway_4_q(), a: m.memes_faq_sway_4_a() },
    { q: m.memes_faq_sway_5_q(), a: m.memes_faq_sway_5_a() },
    { q: m.memes_faq_sway_6_q(), a: m.memes_faq_sway_6_a() },
    { q: m.memes_faq_sway_7_q(), a: m.memes_faq_sway_7_a() },
    { q: m.memes_faq_sway_8_q(), a: m.memes_faq_sway_8_a() },
  ],
  headbop: () => [
    { q: m.memes_faq_headbop_1_q(), a: m.memes_faq_headbop_1_a() },
    { q: m.memes_faq_headbop_2_q(), a: m.memes_faq_headbop_2_a() },
    { q: m.memes_faq_headbop_3_q(), a: m.memes_faq_headbop_3_a() },
    { q: m.memes_faq_headbop_4_q(), a: m.memes_faq_headbop_4_a() },
    blocked(),
    { q: m.memes_faq_headbop_5_q(), a: m.memes_faq_headbop_5_a() },
  ],
}

export function memeFaq(meme: LandingMeme): { q: string; a: string }[] {
  return [...meme.landing.faq, ...(extra[meme.id]?.() ?? [])]
}
