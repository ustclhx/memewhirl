import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import templateConfig from '../../../template.config.ts'
import reportMessages from '../messages/en/memes.json'
import reviewed from './legal-translations.json'

/**
 * 法律页译文跟住英文原文（content/legal/en）：
 * - 配置的每种语言都有每一页（与内容集合一样只看 `<语言>/<页>.mdx`），章节数与英文相同，不带模板底稿标记；
 * - legal-translations.json 记录每份译文核对时英文原文的指纹（服务条款还含 en/memes.json 的三条举报处置承诺）。
 *   英文或举报承诺一改，指纹对不上就报错：按新英文核对、改好译文后，把报错里的新指纹写回该文件。
 * - 非英文页的站内链接带该语言前缀（应用区除外），否则启用多语言后会跳回英文页。
 */
const legalRoot = fileURLToPath(new URL('../content/legal', import.meta.url))
const DRAFT_MARKERS = [
  /模板(?:示例|底稿)/,
  /template (?:example|sample|draft)/i,
  /reviewed by a lawyer/i,
]
const APP_AREA = /^\/(?:app|account|admin|api)(?:\/|$)/

const read = (locale: string, file: string) => readFileSync(join(legalRoot, locale, file), 'utf8')
const sections = (text: string) => text.split('\n').filter((line) => line.startsWith('## ')).length
const pages = readdirSync(join(legalRoot, 'en')).filter((file) => file.endsWith('.mdx'))
const translations = templateConfig.i18n.locales.filter((locale) => locale !== 'en')

/** 译文依据的英文来源：页面原文，服务条款另含经占位符插入的举报处置承诺 */
function sourceFingerprint(file: string): string {
  const parts = [read('en', file)]
  if (file === 'terms.mdx')
    parts.push(
      reportMessages.memes_report_safety_policy,
      reportMessages.memes_report_rights_policy,
      reportMessages.memes_report_repeat_policy,
    )
  return createHash('sha256').update(parts.join('\n\u0000\n')).digest('hex').slice(0, 16)
}

describe('法律页译文', () => {
  it('配置了英文以外的语言', () => {
    expect(translations.length).toBeGreaterThan(0)
  })

  for (const locale of translations)
    it.each(pages)(`${locale}/%s：有译文、章节数与英文相同、按当前英文核对过`, (file) => {
      expect(existsSync(join(legalRoot, locale, file)), `缺少 ${locale}/${file}`).toBe(true)
      const text = read(locale, file)
      expect(sections(text), `${locale}/${file} 章节数`).toBe(sections(read('en', file)))
      const recorded = (reviewed as Record<string, Record<string, string>>)[locale]?.[file]
      expect(
        recorded,
        `英文 ${file} 已变化：按新英文核对 ${locale}/${file} 后，把 scripts/legal-translations.json 的 ${locale}.${file} 改为 ${sourceFingerprint(file)}`,
      ).toBe(sourceFingerprint(file))
    })

  for (const locale of translations)
    it.each(pages)(`${locale}/%s：站内链接带 /${locale} 前缀（应用区除外）`, (file) => {
      const links = [...read(locale, file).matchAll(/\]\((\/[^)\s]*)\)/g)].map(
        (match) => match[1] ?? '',
      )
      for (const link of links)
        if (!APP_AREA.test(link))
          expect(link, `${locale}/${file}`).toMatch(new RegExp(`^/${locale}(?:/|$)`))
    })

  it.each(['en', ...translations])('%s：不带模板底稿标记', (locale) => {
    for (const file of pages)
      if (existsSync(join(legalRoot, locale, file)))
        for (const marker of DRAFT_MARKERS)
          expect(read(locale, file), `${locale}/${file}`).not.toMatch(marker)
  })
})
