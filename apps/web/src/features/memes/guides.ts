import { m } from '../../paraglide/messages.js'
import type { MemeId } from './types.ts'

/**
 * 梗落地页首屏以下的说明：做法、成片说明、选图建议、常见问题与对策、用途（常见问题见 faq.ts，与 FAQPage 结构化数据同源）。
 * 文字都在英文消息文件 memes_guide_*；本文件只排结构，只被落地页组件引用，长文只进落地页分包。
 * 每页按自己的梗写，不互相复制段落；四步是同一套生成流程，步骤标题（按钮名）共用，说明各写各的。
 * 写法以真实流程为准：上传按钮未登录时先去登录（create-view.tsx），勾选确认才开始上传（create-page.tsx），
 * 余额不足时生成按钮换成 Get credits；积分数、免费额度不写死；AI 标注只在结果页，不写成下载文件自带。
 */
type Item = { readonly title: string; readonly text: string }

export interface MemeGuide {
  readonly howTo: { readonly title: string; readonly steps: readonly Item[] }
  /** 拿到的是什么样的视频、费用怎么算 */
  readonly about: { readonly title: string; readonly paragraphs: readonly string[] }
  readonly tips: {
    readonly title: string
    readonly good: readonly string[]
    readonly avoid: readonly string[]
  }
  /** 常见的选图问题和对策，只写换图、裁图这类用户能做的事，不承诺成片效果 */
  readonly fixes: { readonly title: string; readonly items: readonly Item[] }
  readonly ideas: { readonly title: string; readonly items: readonly Item[] }
}

/** 四步同一套生成流程、同样的按钮名，说明按各梗的选图要点和成片用途分开写 */
const steps = (open: string, upload: string, confirm: string, generate: string): Item[] => [
  { title: m.memes_guide_step_open_title(), text: open },
  { title: m.memes_guide_step_upload_title(), text: upload },
  { title: m.memes_guide_step_confirm_title(), text: confirm },
  { title: m.memes_guide_step_generate_title(), text: generate },
]

const guides: Readonly<Record<MemeId, () => MemeGuide>> = {
  dance: () => ({
    howTo: {
      title: m.memes_guide_dance_howto_title(),
      steps: steps(
        m.memes_guide_dance_open_text(),
        m.memes_guide_dance_upload_text(),
        m.memes_guide_dance_confirm_text(),
        m.memes_guide_dance_generate_text(),
      ),
    },
    about: {
      title: m.memes_guide_about_title(),
      paragraphs: [
        m.memes_guide_dance_about_1(),
        m.memes_guide_dance_about_2(),
        m.memes_guide_dance_about_3(),
      ],
    },
    tips: {
      title: m.memes_tips_title(),
      good: [
        m.memes_guide_dance_good_1(),
        m.memes_guide_dance_good_2(),
        m.memes_guide_dance_good_3(),
        m.memes_guide_dance_good_4(),
        m.memes_guide_dance_good_5(),
      ],
      avoid: [
        m.memes_guide_dance_avoid_1(),
        m.memes_guide_dance_avoid_2(),
        m.memes_guide_dance_avoid_3(),
        m.memes_guide_dance_avoid_4(),
        m.memes_guide_dance_avoid_5(),
      ],
    },
    fixes: {
      title: m.memes_guide_fixes_title(),
      items: [
        { title: m.memes_guide_dance_fix_1_title(), text: m.memes_guide_dance_fix_1_text() },
        { title: m.memes_guide_dance_fix_2_title(), text: m.memes_guide_dance_fix_2_text() },
        { title: m.memes_guide_dance_fix_3_title(), text: m.memes_guide_dance_fix_3_text() },
        { title: m.memes_guide_dance_fix_4_title(), text: m.memes_guide_dance_fix_4_text() },
      ],
    },
    ideas: {
      title: m.memes_guide_dance_ideas_title(),
      items: [
        { title: m.memes_guide_dance_idea_1_title(), text: m.memes_guide_dance_idea_1_text() },
        { title: m.memes_guide_dance_idea_2_title(), text: m.memes_guide_dance_idea_2_text() },
        { title: m.memes_guide_dance_idea_3_title(), text: m.memes_guide_dance_idea_3_text() },
        { title: m.memes_guide_dance_idea_4_title(), text: m.memes_guide_dance_idea_4_text() },
      ],
    },
  }),
  hug: () => ({
    howTo: {
      title: m.memes_guide_hug_howto_title(),
      steps: steps(
        m.memes_guide_hug_open_text(),
        m.memes_guide_hug_upload_text(),
        m.memes_guide_hug_confirm_text(),
        m.memes_guide_hug_generate_text(),
      ),
    },
    about: {
      title: m.memes_guide_about_title(),
      paragraphs: [
        m.memes_guide_hug_about_1(),
        m.memes_guide_hug_about_2(),
        m.memes_guide_hug_about_3(),
      ],
    },
    tips: {
      title: m.memes_tips_title(),
      good: [
        m.memes_guide_hug_good_1(),
        m.memes_guide_hug_good_2(),
        m.memes_guide_hug_good_3(),
        m.memes_guide_hug_good_4(),
        m.memes_guide_hug_good_5(),
      ],
      avoid: [
        m.memes_guide_hug_avoid_1(),
        m.memes_guide_hug_avoid_2(),
        m.memes_guide_hug_avoid_3(),
        m.memes_guide_hug_avoid_4(),
        m.memes_guide_hug_avoid_5(),
      ],
    },
    fixes: {
      title: m.memes_guide_fixes_title(),
      items: [
        { title: m.memes_guide_hug_fix_1_title(), text: m.memes_guide_hug_fix_1_text() },
        { title: m.memes_guide_hug_fix_2_title(), text: m.memes_guide_hug_fix_2_text() },
        { title: m.memes_guide_hug_fix_3_title(), text: m.memes_guide_hug_fix_3_text() },
        { title: m.memes_guide_hug_fix_4_title(), text: m.memes_guide_hug_fix_4_text() },
      ],
    },
    ideas: {
      title: m.memes_guide_hug_ideas_title(),
      items: [
        { title: m.memes_guide_hug_idea_1_title(), text: m.memes_guide_hug_idea_1_text() },
        { title: m.memes_guide_hug_idea_2_title(), text: m.memes_guide_hug_idea_2_text() },
        { title: m.memes_guide_hug_idea_3_title(), text: m.memes_guide_hug_idea_3_text() },
        { title: m.memes_guide_hug_idea_4_title(), text: m.memes_guide_hug_idea_4_text() },
      ],
    },
  }),
  sway: () => ({
    howTo: {
      title: m.memes_guide_sway_howto_title(),
      steps: steps(
        m.memes_guide_sway_open_text(),
        m.memes_guide_sway_upload_text(),
        m.memes_guide_sway_confirm_text(),
        m.memes_guide_sway_generate_text(),
      ),
    },
    about: {
      title: m.memes_guide_about_title(),
      paragraphs: [
        m.memes_guide_sway_about_1(),
        m.memes_guide_sway_about_2(),
        m.memes_guide_sway_about_3(),
      ],
    },
    tips: {
      title: m.memes_tips_title(),
      good: [
        m.memes_guide_sway_good_1(),
        m.memes_guide_sway_good_2(),
        m.memes_guide_sway_good_3(),
        m.memes_guide_sway_good_4(),
        m.memes_guide_sway_good_5(),
      ],
      avoid: [
        m.memes_guide_sway_avoid_1(),
        m.memes_guide_sway_avoid_2(),
        m.memes_guide_sway_avoid_3(),
        m.memes_guide_sway_avoid_4(),
        m.memes_guide_sway_avoid_5(),
      ],
    },
    fixes: {
      title: m.memes_guide_fixes_title(),
      items: [
        { title: m.memes_guide_sway_fix_1_title(), text: m.memes_guide_sway_fix_1_text() },
        { title: m.memes_guide_sway_fix_2_title(), text: m.memes_guide_sway_fix_2_text() },
        { title: m.memes_guide_sway_fix_3_title(), text: m.memes_guide_sway_fix_3_text() },
        { title: m.memes_guide_sway_fix_4_title(), text: m.memes_guide_sway_fix_4_text() },
      ],
    },
    ideas: {
      title: m.memes_guide_sway_ideas_title(),
      items: [
        { title: m.memes_guide_sway_idea_1_title(), text: m.memes_guide_sway_idea_1_text() },
        { title: m.memes_guide_sway_idea_2_title(), text: m.memes_guide_sway_idea_2_text() },
        { title: m.memes_guide_sway_idea_3_title(), text: m.memes_guide_sway_idea_3_text() },
        { title: m.memes_guide_sway_idea_4_title(), text: m.memes_guide_sway_idea_4_text() },
      ],
    },
  }),
  headbop: () => ({
    howTo: {
      title: m.memes_guide_headbop_howto_title(),
      steps: steps(
        m.memes_guide_headbop_open_text(),
        m.memes_guide_headbop_upload_text(),
        m.memes_guide_headbop_confirm_text(),
        m.memes_guide_headbop_generate_text(),
      ),
    },
    about: {
      title: m.memes_guide_about_title(),
      paragraphs: [
        m.memes_guide_headbop_about_1(),
        m.memes_guide_headbop_about_2(),
        m.memes_guide_headbop_about_3(),
      ],
    },
    tips: {
      title: m.memes_tips_title(),
      good: [
        m.memes_guide_headbop_good_1(),
        m.memes_guide_headbop_good_2(),
        m.memes_guide_headbop_good_3(),
        m.memes_guide_headbop_good_4(),
        m.memes_guide_headbop_good_5(),
      ],
      avoid: [
        m.memes_guide_headbop_avoid_1(),
        m.memes_guide_headbop_avoid_2(),
        m.memes_guide_headbop_avoid_3(),
        m.memes_guide_headbop_avoid_4(),
        m.memes_guide_headbop_avoid_5(),
      ],
    },
    fixes: {
      title: m.memes_guide_fixes_title(),
      items: [
        { title: m.memes_guide_headbop_fix_1_title(), text: m.memes_guide_headbop_fix_1_text() },
        { title: m.memes_guide_headbop_fix_2_title(), text: m.memes_guide_headbop_fix_2_text() },
        { title: m.memes_guide_headbop_fix_3_title(), text: m.memes_guide_headbop_fix_3_text() },
        { title: m.memes_guide_headbop_fix_4_title(), text: m.memes_guide_headbop_fix_4_text() },
      ],
    },
    ideas: {
      title: m.memes_guide_headbop_ideas_title(),
      items: [
        { title: m.memes_guide_headbop_idea_1_title(), text: m.memes_guide_headbop_idea_1_text() },
        { title: m.memes_guide_headbop_idea_2_title(), text: m.memes_guide_headbop_idea_2_text() },
        { title: m.memes_guide_headbop_idea_3_title(), text: m.memes_guide_headbop_idea_3_text() },
        { title: m.memes_guide_headbop_idea_4_title(), text: m.memes_guide_headbop_idea_4_text() },
      ],
    },
  }),
  'fashion-show': () => ({
    howTo: {
      title: m.memes_guide_fashion_show_howto_title(),
      steps: steps(
        m.memes_guide_fashion_show_open_text(),
        m.memes_guide_fashion_show_upload_text(),
        m.memes_guide_fashion_show_confirm_text(),
        m.memes_guide_fashion_show_generate_text(),
      ),
    },
    about: {
      title: m.memes_guide_about_title(),
      paragraphs: [
        m.memes_guide_fashion_show_about_1(),
        m.memes_guide_fashion_show_about_2(),
        m.memes_guide_fashion_show_about_3(),
      ],
    },
    tips: {
      title: m.memes_tips_title(),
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
    fixes: {
      title: m.memes_guide_fixes_title(),
      items: [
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
    },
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
  }),
}

/** 渲染时取文案（消息函数按当前语言求值）；没有说明的梗返回 undefined */
export function memeGuide(id: MemeId): MemeGuide | undefined {
  return guides[id]?.()
}
