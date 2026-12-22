// 没有 Intl.Segmenter 的旧浏览器用的扩展字形簇切分（Unicode 标准附件 29 的 GB3–GB13 与 GB9c）。
// 属性取自正则的 Unicode 属性；JS 正则没有的（韩文音节类型、前置符、印度系辅音与连接符）按 Unicode 16 数据写成区间。

type Kind =
  | 'CR'
  | 'LF'
  | 'Control'
  | 'Extend'
  | 'ZWJ'
  | 'RI'
  | 'Prepend'
  | 'SpacingMark'
  | 'L'
  | 'V'
  | 'T'
  | 'LV'
  | 'LVT'
  | 'Other'

const PREPEND =
  /[\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u0D4E\u{110BD}\u{110CD}\u{111C2}\u{111C3}\u{113D1}\u{1193F}\u{11941}\u{11A3A}\u{11A84}-\u{11A89}\u{11D46}\u{11F02}]/u
// Mc 中被排除在 SpacingMark 之外的字符（缅文、傣文等），以及按 SpacingMark 处理的泰文、老挝文 AM
const NOT_SPACING =
  /[\u102B\u102C\u1038\u1062-\u1064\u1067-\u106D\u1083\u1087-\u108C\u108F\u109A-\u109C\u1A61\u1A63\u1A64\uAA7B\uAA7D\u{11720}\u{11721}]/u
const EXTEND = /[\p{Grapheme_Extend}\p{Emoji_Modifier}]/u
const SPACING = /\p{Mc}|[\u0E33\u0EB3]/u
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u
// GB9c：印度系文字的辅音、连接符（virama）
const CONSONANT =
  /[\u0915-\u0939\u0958-\u095F\u0978-\u097F\u0995-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09DC\u09DD\u09DF\u09F0\u09F1\u0A95-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0AF9\u0B15-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B5C\u0B5D\u0B5F\u0B71\u0C15-\u0C28\u0C2A-\u0C39\u0C58-\u0C5A\u0D15-\u0D3A]/u
const LINKER = /[\u094D\u09CD\u0ACD\u0B4D\u0C4D\u0D4D]/u

/** GB9c 中辅音、连接符之间允许夹着的字符：零宽不连字（U+200C）以外的 Extend 与 ZWJ */
function incbExtend(char: string, kind: Kind): boolean {
  return kind === 'ZWJ' || (kind === 'Extend' && char !== '\u200C')
}

function kindOf(char: string): Kind {
  const cp = char.codePointAt(0) ?? 0
  if (cp === 0x0d) return 'CR'
  if (cp === 0x0a) return 'LF'
  if (cp === 0x200d) return 'ZWJ'
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return 'RI'
  if (PREPEND.test(char)) return 'Prepend'
  if (EXTEND.test(char)) return 'Extend'
  if (CONTROL.test(char)) return 'Control'
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0xa960 && cp <= 0xa97c)) return 'L'
  if ((cp >= 0x1160 && cp <= 0x11a7) || (cp >= 0xd7b0 && cp <= 0xd7c6)) return 'V'
  if ((cp >= 0x11a8 && cp <= 0x11ff) || (cp >= 0xd7cb && cp <= 0xd7fb)) return 'T'
  if (cp >= 0xac00 && cp <= 0xd7a3) return (cp - 0xac00) % 28 === 0 ? 'LV' : 'LVT'
  if (SPACING.test(char) && !NOT_SPACING.test(char)) return 'SpacingMark'
  return 'Other'
}

/** 把文字切成扩展字形簇（与 Intl.Segmenter 的 grapheme 粒度一致） */
export function segmentGraphemes(text: string): string[] {
  const clusters: string[] = []
  let current = ''
  let prev: Kind | null = null
  // GB11：当前簇以象形符号起头、其后只有 Extend，再遇 ZWJ
  let pictographic = false
  let pictographicZwj = false
  // GB12/13：当前连续区旗符号个数
  let regional = 0
  // GB9c：辅音后已出现连接符（中间只有 Extend、连接符）
  let consonant = false
  let linked = false

  for (const char of text) {
    const kind = kindOf(char)
    const isPictographic = PICTOGRAPHIC.test(char)
    let join = false
    if (prev !== null) {
      if (prev === 'CR' && kind === 'LF') join = true
      else if (prev === 'CR' || prev === 'LF' || prev === 'Control') join = false
      else if (kind === 'CR' || kind === 'LF' || kind === 'Control') join = false
      else if (prev === 'L' && (kind === 'L' || kind === 'V' || kind === 'LV' || kind === 'LVT'))
        join = true
      else if ((prev === 'LV' || prev === 'V') && (kind === 'V' || kind === 'T')) join = true
      else if ((prev === 'LVT' || prev === 'T') && kind === 'T') join = true
      else if (kind === 'Extend' || kind === 'ZWJ' || kind === 'SpacingMark') join = true
      else if (prev === 'Prepend') join = true
      else if (consonant && linked && CONSONANT.test(char)) join = true
      else if (prev === 'ZWJ' && pictographicZwj && isPictographic) join = true
      else if (prev === 'RI' && kind === 'RI' && regional % 2 === 1) join = true
    }
    if (!join && current) {
      clusters.push(current)
      current = ''
    }
    current += char

    // 更新跨字符的状态
    if (isPictographic) {
      pictographic = true
      pictographicZwj = false
    } else if (kind === 'ZWJ') pictographicZwj = pictographic && prev !== 'ZWJ'
    else if (kind !== 'Extend') pictographic = pictographicZwj = false

    regional = kind === 'RI' ? regional + 1 : 0

    if (CONSONANT.test(char)) {
      consonant = true
      linked = false
    } else if (consonant && LINKER.test(char)) linked = true
    else if (!(consonant && incbExtend(char, kind))) consonant = linked = false

    prev = kind
  }
  if (current) clusters.push(current)
  return clusters
}
