import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// 法律页各语言版本与英文原文保持一致：不带模板底稿标记，章节数相同，英文更新后译文也要更新（更新日期不早于英文）。
// 违反时把译文按英文原文重写，并把 updatedAt 改成不早于英文的日期。
const legalRoot = fileURLToPath(new URL('../content/legal', import.meta.url))
const DRAFT_MARKERS = [
  /本页为模板示例/,
  /template (?:example|sample)/i,
  /have (?:it|this page) reviewed by a lawyer/i,
]

const read = (locale: string, file: string) => readFileSync(join(legalRoot, locale, file), 'utf8')
const updatedAt = (text: string) => /^updatedAt:\s*(\S+)\s*$/m.exec(text)?.[1] ?? ''
const sections = (text: string) => text.split('\n').filter((line) => line.startsWith('## ')).length

const locales = readdirSync(legalRoot).filter((name) => name !== 'en')
const pages = readdirSync(join(legalRoot, 'en')).filter((file) => file.endsWith('.mdx'))

describe('法律页译文', () => {
  it.each(pages)('%s：每种语言都有译文，章节数与英文相同，更新日期不早于英文', (file) => {
    const source = read('en', file)
    for (const locale of locales) {
      const text = read(locale, file)
      expect(sections(text), `${locale}/${file} 章节数`).toBe(sections(source))
      expect(updatedAt(text) >= updatedAt(source), `${locale}/${file} updatedAt`).toBe(true)
    }
  })

  it('任何语言都不带模板底稿标记', () => {
    for (const locale of ['en', ...locales])
      for (const file of readdirSync(join(legalRoot, locale)).filter((name) =>
        name.endsWith('.mdx'),
      ))
        for (const marker of DRAFT_MARKERS)
          expect(read(locale, file), `${locale}/${file}`).not.toMatch(marker)
  })
})
