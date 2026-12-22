import { localePrefix, prefixLocale } from '../i18n/locale-url.ts'
import { KLING_COST_PATH } from '../kling-cost/seo.ts'
import { landingMemes } from '../memes/config.ts'
import { memePath } from '../memes/layout.ts'
import { OBSESSION_PATH } from '../obsession/seo.ts'

/**
 * 预渲染范围（openspec add-marketing-i18n-seo design.md 决策 2）：首页、博客、法律页与文档页在构建期
 * 生成静态 HTML，访客请求不经过数据库（specs/marketing-site「营销页预渲染」）。
 * 定价页（/pricing）读取套餐数据，由 tasks.md 3.2 单独处理，不在这里预渲染。
 *
 * vite.config.ts 据此配置 TanStack Start 的 prerender.filter，因此这里不引用任何运行时模块。
 */
export const PRERENDERED_PREFIXES = ['/blog', '/legal', '/docs', '/guides'] as const

/** 本项目另外预渲染的公开页：梗落地页（按梗配置生成）、免费滑块动画页、Kling 成本页与投诉页。都不读数据库。 */
export const PRERENDERED_PROJECT_PATHS: readonly string[] = [
  ...landingMemes.map((meme) => memePath(meme.slug)),
  OBSESSION_PATH,
  KLING_COST_PATH,
  '/report',
]

/** 去掉语言前缀后判断是否预渲染；`locales` 为模板配置中的全部语言 */
export function isPrerenderedPath(path: string, locales: readonly string[]): boolean {
  const pathname = (path.split(/[?#]/)[0] ?? '').replace(/\/+$/, '') || '/'
  const [, first = '', ...rest] = pathname.split('/')
  const delocalized = prefixLocale(first, locales)
    ? `/${rest.join('/')}`.replace(/\/$/, '') || '/'
    : pathname
  if (delocalized === '/' || PRERENDERED_PROJECT_PATHS.includes(delocalized)) return true
  return PRERENDERED_PREFIXES.some(
    (prefix) => delocalized === prefix || delocalized.startsWith(`${prefix}/`),
  )
}

/** 预渲染的入口页面：各语言首页（小写前缀，默认语言无前缀），其余页面由链接爬取得到 */
export function prerenderEntryPages(
  locales: readonly string[],
  defaultLocale: string,
): { path: string }[] {
  return locales.map((locale) => ({
    path: locale === defaultLocale ? '/' : `/${localePrefix(locale)}`,
  }))
}
