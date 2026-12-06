import templateConfig from '../../../template.config.ts'

// e2e 按项目实际启用的语言构造用例：单语言（i18n.enabled 为 false）只编译默认语言，
// 配置里列着但未启用的语言前缀不服务（与 scripts/i18n-project.ts 的 activeLocales 一致）。
const { i18n } = templateConfig
export const defaultLocale = i18n.defaultLocale
export const multilingual = i18n.enabled !== false
export const activeLocales: readonly string[] = multilingual ? i18n.locales : [defaultLocale]
export const otherLocales = activeLocales.filter((locale) => locale !== defaultLocale)
export const inactiveLocales = i18n.locales.filter((locale) => !activeLocales.includes(locale))
