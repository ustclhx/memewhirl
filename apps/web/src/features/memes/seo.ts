import type { SeoPage } from '../seo/metadata.ts'
import { landingMemes } from './config.ts'
import { memePath } from './layout.ts'
import type { LandingMeme } from './types.ts'

// 公开页清单只用纯数据与字符串：构建插件（og-images、站点地图）在 Node 中读取，不能依赖运行时文案模块。

export function memeSeoPage(meme: LandingMeme, locale: string): SeoPage {
  const path = memePath(meme.slug)
  return {
    path,
    locale,
    title: meme.landing.title,
    // 有消息键描述的梗页（seo/descriptions.ts）在运行时换上，这里先用首屏导语
    description: meme.landing.intro,
    lastmod: meme.landing.updatedAt,
    titleMain: meme.landing.title,
    anchorShort: `AI ${meme.name}`,
    parent: '/',
    priority: 'money',
    related: landingMemes
      .filter((other) => other.id !== meme.id)
      .map((other) => memePath(other.slug)),
  }
}

export const REPORT_PATH = '/report'
export const REPORT_TITLE = 'Copyright and likeness report'
export const REPORT_DESCRIPTION =
  'Report a video that uses your work or likeness without permission, report a rule violation, or appeal a blocked picture.'

export function reportSeoPage(locale: string): SeoPage {
  return {
    path: REPORT_PATH,
    locale,
    title: REPORT_TITLE,
    description: REPORT_DESCRIPTION,
    titleMain: REPORT_TITLE,
    anchorShort: 'Report',
    parent: '/',
  }
}

/** 公开页 → 对应的梗（只有梗页有专属分享图） */
export function memeForPath(path: string): LandingMeme | undefined {
  return landingMemes.find((meme) => memePath(meme.slug) === path)
}
