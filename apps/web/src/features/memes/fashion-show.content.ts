import { m } from '../../paraglide/messages.js'
import type { MemeContent } from './content.ts'

// 时装秀落地页首屏以下的说明与问答，由 content.ts 动态加载，只在本页下载。
// 各梗共用的标题和「图片为什么被拦截」问答由 guides.ts、faq.ts 补上：在这里引用会让它们单独拆包，拖大其他梗页。
// 照片规则（梗配置 photo: 'self'）：真人照片只收使用者本人、单人、年满 18 岁的，原创卡通和手绘也可以，与生成页确认文案、服务端同意记录一致。
export const fashionShowContent = (): MemeContent => ({
  howTo: {
    title: m.memes_guide_fashion_show_howto_title(),
    steps: [
      m.memes_guide_fashion_show_open_text(),
      m.memes_guide_fashion_show_upload_text(),
      m.memes_guide_fashion_show_confirm_text(),
      m.memes_guide_fashion_show_generate_text(),
    ],
  },
  about: [
    m.memes_guide_fashion_show_about_1(),
    m.memes_guide_fashion_show_about_2(),
    m.memes_guide_fashion_show_about_3(),
  ],
  tips: {
    good: [
      m.memes_guide_fashion_show_good_1(),
      m.memes_guide_fashion_show_good_2(),
      m.memes_guide_fashion_show_good_3(),
      m.memes_guide_fashion_show_good_4(),
      m.memes_guide_fashion_show_good_5(),
    ],
    avoid: [
      m.memes_guide_fashion_show_avoid_1(),
      m.memes_guide_fashion_show_avoid_2(),
      m.memes_guide_fashion_show_avoid_3(),
      m.memes_guide_fashion_show_avoid_4(),
      m.memes_guide_fashion_show_avoid_5(),
    ],
  },
  fixes: [
    {
      title: m.memes_guide_fashion_show_fix_1_title(),
      text: m.memes_guide_fashion_show_fix_1_text(),
    },
    {
      title: m.memes_guide_fashion_show_fix_2_title(),
      text: m.memes_guide_fashion_show_fix_2_text(),
    },
    {
      title: m.memes_guide_fashion_show_fix_3_title(),
      text: m.memes_guide_fashion_show_fix_3_text(),
    },
    {
      title: m.memes_guide_fashion_show_fix_4_title(),
      text: m.memes_guide_fashion_show_fix_4_text(),
    },
  ],
  ideas: {
    title: m.memes_guide_fashion_show_ideas_title(),
    items: [
      {
        title: m.memes_guide_fashion_show_idea_1_title(),
        text: m.memes_guide_fashion_show_idea_1_text(),
      },
      {
        title: m.memes_guide_fashion_show_idea_2_title(),
        text: m.memes_guide_fashion_show_idea_2_text(),
      },
      {
        title: m.memes_guide_fashion_show_idea_3_title(),
        text: m.memes_guide_fashion_show_idea_3_text(),
      },
      {
        title: m.memes_guide_fashion_show_idea_4_title(),
        text: m.memes_guide_fashion_show_idea_4_text(),
      },
    ],
  },
  faq: [
    { q: m.memes_faq_fashion_show_photo_q(), a: m.memes_faq_fashion_show_photo_a() },
    { q: m.memes_faq_fashion_show_people_q(), a: m.memes_faq_fashion_show_people_a() },

    { q: m.memes_faq_fashion_show_trend_q(), a: m.memes_faq_fashion_show_trend_a() },
    { q: m.memes_faq_fashion_show_look_q(), a: m.memes_faq_fashion_show_look_a() },
    { q: m.memes_faq_fashion_show_outfit_q(), a: m.memes_faq_fashion_show_outfit_a() },
    { q: m.memes_faq_fashion_show_length_q(), a: m.memes_faq_fashion_show_length_a() },
    { q: m.memes_faq_fashion_show_credits_q(), a: m.memes_faq_fashion_show_credits_a() },
    { q: m.memes_faq_fashion_show_sound_q(), a: m.memes_faq_fashion_show_sound_a() },
    { q: m.memes_faq_fashion_show_group_q(), a: m.memes_faq_fashion_show_group_a() },
    { q: m.memes_faq_fashion_show_cartoon_q(), a: m.memes_faq_fashion_show_cartoon_a() },
    { q: m.memes_faq_fashion_show_likeness_q(), a: m.memes_faq_fashion_show_likeness_a() },
    { q: m.memes_faq_fashion_show_affiliation_q(), a: m.memes_faq_fashion_show_affiliation_a() },
  ],
})
