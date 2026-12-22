// 访客输入的清理（openspec add-obsession-animation design D4）：只在内存里用于绘制，不进地址、日志、统计或存储。

/** 气泡文字最多几个字形簇（输入框计数 obsession_text_count 的 {max}） */
export const TEXT_MAX = 12

// 控制符、格式符（零宽连接符除外，组合表情需要它）与双向文字控制符
const CONTROL = /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/gu

// 旧浏览器没有 Intl.Segmenter：进页时按需加载回退与它的 Unicode 属性表（其他浏览器不下载），
// 加载完成前按码点切分
let fallback = (text: string): string[] => Array.from(text)
if (typeof Intl === 'undefined' || !('Segmenter' in Intl))
  void import('./graphemes.ts').then((module) => {
    fallback = module.segmentGraphemes
  })

function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    return Array.from(segmenter.segment(text), (part) => part.segment)
  }
  return fallback(text)
}

/** 按字形簇计数（输入框右侧的 {count} / {max}） */
export function graphemeCount(text: string): number {
  return graphemes(text).length
}

/** 气泡文字：去控制符、合并空白、按字形簇截到 max */
export function cleanText(raw: string, max: number = TEXT_MAX): string {
  const flat = raw.replace(CONTROL, '').replace(/\s+/g, ' ').trimStart()
  return graphemes(flat).slice(0, max).join('')
}

const LETTER = /^\p{L}\p{M}*$/u

/** 首字母：只取最后输入的一个字母并转大写；大写后变成多个字形（如 ß → SS）时保留原字母；没有字母时为空串 */
export function cleanLetter(raw: string): string {
  const letter = graphemes(raw.replace(CONTROL, ''))
    .filter((part) => LETTER.test(part))
    .at(-1)
  if (!letter) return ''
  const upper = letter.toLocaleUpperCase()
  return graphemes(upper).length === 1 && LETTER.test(upper) ? upper : letter
}
