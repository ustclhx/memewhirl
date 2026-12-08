import { isAppAreaPath } from '../i18n/app-area.ts'
import {
  type LocaleSite,
  localePath,
  prefixLocale,
  siteOfLocale,
  siteRouting,
} from '../i18n/locale-url.ts'

/**
 * 内容页（法律页、博客、文档、指南）正文里的站内链接按页面语言加前缀：MDX 源文件一律写不带语言前缀的地址，
 * 开启多语言时按该语言所在站点的地址规则改写（默认语言无前缀，其余 `/<小写 id>`；应用区不加前缀；已带配置语言前缀的不再加）。
 * 作用于渲染后的 HTML，Markdown 普通链接、带标题链接、引用式链接与 `<a>` 都已是 `<a href>`。
 * 构建期在 Node 中执行，只引用不依赖运行时的模块。
 */
export function localizeContentLinks(
  html: string,
  locale: string,
  i18n: {
    readonly enabled: boolean
    readonly locales: readonly string[]
    readonly defaultLocale: string
  },
  sites: readonly LocaleSite[] = [],
): string {
  // 关闭多语言时只服务默认语言、地址无前缀（routing.ts 的 localeRewrite 同样只在开启时改写）
  if (!i18n.enabled) return html
  const { defaultLocale } = siteRouting(siteOfLocale(locale, sites), i18n, sites)
  return html.replace(
    /(<a\b[^>]*?\shref=")(\/(?!\/)[^"?#]*)([^"]*")/g,
    (match, head: string, path: string, rest: string) => {
      const first = path.split('/')[1] ?? ''
      if (isAppAreaPath(path.toLowerCase()) || prefixLocale(first, i18n.locales)) return match
      return `${head}${localePath(path, locale, defaultLocale)}${rest}`
    },
  )
}
