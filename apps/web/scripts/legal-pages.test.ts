import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBuilder } from '@content-collections/core'
import { describe, expect, it, vi } from 'vitest'
import templateConfig from '../../../template.config.ts'
import reportMessages from '../messages/en/memes.json'
import reviewed from './legal-translations.json'

/**
 * 法律页译文跟住英文原文（content/legal/en）：
 * - 配置的每种语言都有每一页（清单取自内容集合实际收录的文件），章节数与英文相同，不带模板底稿标记；
 * - legal-translations.json 记录每份译文核对时英文原文的指纹（服务条款还含 en/memes.json 的三条举报处置承诺）。
 *   英文或举报承诺一改，指纹对不上就报错：按新英文核对、改好译文后，把报错里的新指纹写回该文件。
 * 站内链接在源文件里一律不带语言前缀，构建时按页面语言加（src/features/marketing/content-links.ts）。
 */
// 构建整份内容要编译 MDX，放宽时限
vi.setConfig({ testTimeout: 20_000 })

const legalRoot = fileURLToPath(new URL('../content/legal', import.meta.url))
const DRAFT_MARKERS = [
  /模板(?:示例|底稿)/,
  /template (?:example|sample|draft)/i,
  /reviewed by a lawyer/i,
]

const read = (locale: string, file: string) => readFileSync(join(legalRoot, locale, file), 'utf8')
const sections = (text: string) => text.split('\n').filter((line) => line.startsWith('## ')).length
/**
 * 法律页清单取自内容集合实际收录的文件：用真实的 content-collections.ts 构建一份到临时目录，读 allLegalPages 的 _meta.filePath，
 * 检查与网站收录规则不可能不一致。
 */
async function collectedLegalFiles(): Promise<string[]> {
  const configPath = fileURLToPath(new URL('../content-collections.ts', import.meta.url))
  const appRoot = fileURLToPath(new URL('..', import.meta.url))
  const tempRoot = fileURLToPath(new URL('../.content-collections/test', import.meta.url))
  mkdirSync(tempRoot, { recursive: true })
  const outputDir = mkdtempSync(join(tempRoot, 'legal-'))
  try {
    const fixturePath = join(outputDir, 'content-collections.ts')
    const up = relative(outputDir, appRoot)
    writeFileSync(
      fixturePath,
      readFileSync(configPath, 'utf8')
        .replace("from '../../template.config.ts'", `from '${up}/../../template.config.ts'`)
        .replaceAll("directory: 'content/", `directory: '${up}/content/`)
        .replaceAll("from './", `from '${up}/`),
    )
    const builder = await createBuilder(fixturePath, {
      configName: 'content-collection-config.mjs',
      outputDir,
      cacheDir: join(outputDir, 'cache'),
    })
    await builder.build()
    const source = readFileSync(join(outputDir, 'allLegalPages.js'), 'utf8')
    const pages: { _meta: { filePath: string } }[] = JSON.parse(
      source.slice(source.indexOf('['), source.lastIndexOf(']') + 1),
    )
    return pages.map((page) => page._meta.filePath.split(sep).join('/')).sort()
  } finally {
    rmSync(outputDir, { recursive: true, force: true })
  }
}

const collected = await collectedLegalFiles()
/** 语言 → 该语言下的页面（相对语言目录的路径） */
const byLocale = new Map<string, string[]>()
for (const filePath of collected) {
  const [locale = '', ...rest] = filePath.split('/')
  byLocale.set(locale, [...(byLocale.get(locale) ?? []), rest.join('/')])
}
const mdxIn = (locale: string) => byLocale.get(locale) ?? []
const localeDirs = [...byLocale.keys()]
const pages = byLocale.get('en') ?? []
const translations = templateConfig.i18n.locales.filter((locale) => locale !== 'en')
const recordedFor = (locale: string) =>
  (reviewed as Record<string, Record<string, string>>)[locale] ?? {}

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
  it('配置了英文以外的语言，英文有法律页', () => {
    expect(translations.length).toBeGreaterThan(0)
    expect(pages.length).toBeGreaterThan(0)
  })

  it.each(translations)('%s：页面与英文一一对应，核对记录也一一对应', (locale) => {
    expect(mdxIn(locale), `${locale} 的法律页`).toEqual(pages)
    expect(Object.keys(recordedFor(locale)).sort(), `legal-translations.json 的 ${locale}`).toEqual(
      pages,
    )
  })

  it('核对记录只含配置的语言', () => {
    expect(Object.keys(reviewed).sort()).toEqual([...translations].sort())
  })

  for (const locale of translations)
    it.each(pages)(`${locale}/%s：章节数与英文相同、按当前英文核对过`, (file) => {
      const text = read(locale, file)
      expect(sections(text), `${locale}/${file} 章节数`).toBe(sections(read('en', file)))
      expect(
        recordedFor(locale)[file],
        `英文 ${file} 已变化：按新英文核对 ${locale}/${file} 后，把 scripts/legal-translations.json 的 ${locale}.${file} 改为 ${sourceFingerprint(file)}`,
      ).toBe(sourceFingerprint(file))
    })

  it('任何语言目录的法律页都不带模板底稿标记', () => {
    for (const locale of localeDirs)
      for (const file of mdxIn(locale))
        for (const marker of DRAFT_MARKERS)
          expect(read(locale, file), `${locale}/${file}`).not.toMatch(marker)
  })
})
