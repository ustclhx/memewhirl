import { m } from '../../paraglide/messages.js'
import type { LandingMeme, MemeId } from './types.ts'

// 梗落地页常见问题：梗配置里的原有问答在前，新增问答走消息键接在后面（改写过的原有问答走消息键插回原位）。页面与路由 head 的 FAQPage 都用 memeFaq，
// 两边同一份问答。不放进梗配置：梗配置也被构建插件（分享图、站点地图）在 Node 里读取，那时消息模块还没编译。

/** 被拦截的图片：Dance、Hug、Head Bop、Fashion Show 四页同一条问答 */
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
  'fashion-show': () => [
    { q: m.memes_faq_fashion_show_trend_q(), a: m.memes_faq_fashion_show_trend_a() },
    { q: m.memes_faq_fashion_show_look_q(), a: m.memes_faq_fashion_show_look_a() },
    { q: m.memes_faq_fashion_show_outfit_q(), a: m.memes_faq_fashion_show_outfit_a() },
    { q: m.memes_faq_fashion_show_length_q(), a: m.memes_faq_fashion_show_length_a() },
    { q: m.memes_faq_fashion_show_credits_q(), a: m.memes_faq_fashion_show_credits_a() },
    { q: m.memes_faq_fashion_show_sound_q(), a: m.memes_faq_fashion_show_sound_a() },
    { q: m.memes_faq_fashion_show_group_q(), a: m.memes_faq_fashion_show_group_a() },
    { q: m.memes_faq_fashion_show_cartoon_q(), a: m.memes_faq_fashion_show_cartoon_a() },
    { q: m.memes_faq_fashion_show_likeness_q(), a: m.memes_faq_fashion_show_likeness_a() },
    blocked(),
    { q: m.memes_faq_fashion_show_affiliation_q(), a: m.memes_faq_fashion_show_affiliation_a() },
  ],
}

/** 插在梗配置原有问答中间的消息键问答：at 为插入位置（配置问答的下标），保持原有显示顺序 */
const inserted: Partial<Record<MemeId, { at: number; item: () => { q: string; a: string } }>> = {
  headbop: {
    at: 3,
    item: () => ({ q: m.memes_faq_headbop_howto_q(), a: m.memes_faq_headbop_howto_a() }),
  },
  'fashion-show': {
    at: 0,
    item: () => ({ q: m.memes_faq_fashion_show_photo_q(), a: m.memes_faq_fashion_show_photo_a() }),
  },
}

export function memeFaq(meme: LandingMeme): { q: string; a: string }[] {
  const own = [...meme.landing.faq]
  const insert = inserted[meme.id]
  if (insert) own.splice(insert.at, 0, insert.item())
  return [...own, ...(extra[meme.id]?.() ?? [])]
}
