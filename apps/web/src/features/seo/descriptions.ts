import { m } from '../../paraglide/messages.js'
import { baseLocale, isLocale } from '../../paraglide/runtime.js'
import { KLING_COST_PATH } from '../kling-cost/seo.ts'
import { memeForPath } from '../memes/seo.ts'
import type { MemeId } from '../memes/types.ts'
import { OBSESSION_PATH } from '../obsession/seo.ts'
import type { SeoPage } from './metadata.ts'

// 走消息键的元描述：页面 head 与 /llms.txt、内链区块用的运行时清单都经 withMessageDescription 取同一份。
// 公开页清单（pages.ts）也被构建插件（分享图、站点地图）在 Node 里读取，那时消息模块还没编译，
// 所以清单本身不带这些描述（梗页先用首屏导语占位）；构建期产物都不输出描述，只有运行时读它。
type Describe = (options: { locale: ReturnType<typeof localeOf> }) => string

const memeDescriptions: Partial<Record<MemeId, Describe>> = {
  dance: (options) => m.memes_meta_description_dance({}, options),
  hug: (options) => m.memes_meta_description_hug({}, options),
  sway: (options) => m.memes_meta_description_sway({}, options),
  'fashion-show': (options) => m.memes_meta_description_fashion_show({}, options),
}

const staticDescriptions: Readonly<Record<string, Describe>> = {
  '/pricing': (options) => m.pricing_page_meta_description({}, options),
  [OBSESSION_PATH]: (options) => m.obsession_meta_description({}, options),
  [KLING_COST_PATH]: (options) => m.kling_cost_meta_description({}, options),
}

const localeOf = (locale: string) => (isLocale(locale) ? locale : baseLocale)

/** 有消息键描述的页面换成消息文案，其余原样返回 */
export function withMessageDescription(page: SeoPage): SeoPage {
  const meme = memeForPath(page.path)
  const describe = meme ? memeDescriptions[meme.id] : staticDescriptions[page.path]
  return describe ? { ...page, description: describe({ locale: localeOf(page.locale) }) } : page
}
