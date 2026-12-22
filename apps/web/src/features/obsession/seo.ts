import type { SeoPage } from '../seo/metadata.ts'

// 公开页清单只用纯数据与字符串：构建插件（站点地图等）在 Node 中读取，不能依赖运行时文案模块。
// 英文描述走消息键 obsession_meta_description，运行时由 seo/descriptions.ts 换上；清单里先用标题占位。

export const OBSESSION_PATH = '/obsession-animation'
export const OBSESSION_TITLE = 'Obsession Animation Maker (Free)'
/** 面包屑末项与短锚文本；与消息 obsession_breadcrumb 相同（测试核对），结构化数据用这里的纯数据避免文案进路由树 */
export const OBSESSION_BREADCRUMB = 'Obsession Animation'
/** 自绘分享图 1200×630（public/obsession/og.png），不走梗页的构建期分享图 */
export const OBSESSION_COVER = '/obsession/og.png'
/** 分享图的画面描述（设计稿给定） */
export const OBSESSION_COVER_ALT =
  'A heart-eyed orange cat thinks about a strawberry beside the words Obsession Animation Maker.'
/** 服务端输出的首帧海报，浏览器挂载画布后替换 */
export const OBSESSION_POSTER = '/obsession/poster.svg'

export function obsessionSeoPage(locale: string): SeoPage {
  return {
    path: OBSESSION_PATH,
    locale,
    title: OBSESSION_TITLE,
    description: OBSESSION_TITLE,
    titleMain: 'Obsession Animation Maker',
    anchorShort: OBSESSION_BREADCRUMB,
    parent: '/',
    cover: OBSESSION_COVER,
    coverAlt: OBSESSION_COVER_ALT,
    // 正文实质修改时手动更新（站点地图 lastmod）
    lastmod: '2026-12-22',
  }
}
