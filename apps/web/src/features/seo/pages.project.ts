import type { TemplateConfig } from '@memewhirl/config'
import { klingCostSeoPage } from '../kling-cost/seo.ts'
import { landingMemes } from '../memes/config.ts'
import { memeSeoPage, reportSeoPage } from '../memes/seo.ts'
import { obsessionSeoPage } from '../obsession/seo.ts'
import type { SeoPage } from './metadata.ts'

/**
 * 项目自有的公开页面注册入口（openspec seo-internal-linking design 决策 1）。
 * 模板首次交付后本文件归项目所有，template-sync 不再覆盖。
 *
 * 梗落地页按梗配置生成（加梗只改配置；没有落地页的预置动作不进来），另有免费滑块动画页、Kling 成本页与版权和肖像投诉页。每页进入站点地图、分享图与内链校验。
 */
export function projectPages(context: {
  /** 当前生成的语言 */
  locale: string
  defaultLocale: string
  now: Date
  config: TemplateConfig
}): SeoPage[] {
  return [
    ...landingMemes.map((meme) => memeSeoPage(meme, context.locale)),
    obsessionSeoPage(context.locale),
    klingCostSeoPage(context.locale),
    reportSeoPage(context.locale),
  ]
}
