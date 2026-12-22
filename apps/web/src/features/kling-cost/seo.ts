import type { SeoPage } from '../seo/metadata.ts'

// 公开页清单只用纯数据与字符串（构建插件在 Node 中读取），费率、计算器与问答都不能从这里引用：
// 本文件会进所有页面都下载的路由树。英文描述走消息键 kling_cost_meta_description，由 seo/descriptions.ts 换上。

export const KLING_COST_PATH = '/kling-4-5-cost'
/** 与消息 kling_cost_meta_title 相同（测试核对） */
export const KLING_COST_TITLE = 'Is Kling 4.5 Free? Cost Calculator'
/** 面包屑末项与短锚文本；与消息 kling_cost_breadcrumb 相同（测试核对） */
export const KLING_COST_BREADCRUMB = 'Kling 4.5 cost'
/** 正文实质修改时手动更新：站点地图 lastmod 与页末「Last updated」 */
export const KLING_COST_UPDATED = '2026-12-22'

export function klingCostSeoPage(locale: string): SeoPage {
  return {
    path: KLING_COST_PATH,
    locale,
    title: KLING_COST_TITLE,
    description: KLING_COST_TITLE,
    titleMain: KLING_COST_BREADCRUMB,
    parent: '/',
    // 原创分享图 1200×630：不含价格（会过期）与对方标志
    cover: '/kling-cost/og.png',
    coverAlt:
      'A price tag with a dollar sign and a question mark beside the words Is Kling 4.5 free?',
    lastmod: KLING_COST_UPDATED,
  }
}
