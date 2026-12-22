// 没有 Intl.Segmenter 的旧浏览器用的扩展字形簇切分（Unicode 标准附件 29 的 GB3–GB13 与 GB9c）。
// 属性全部来自同一版本的 Unicode 数据（grapheme-data.ts），不用旧浏览器正则自带的、版本不一的属性。

import {
  CONSONANT,
  CONTROL,
  EXTEND,
  HANGUL_L,
  HANGUL_T,
  HANGUL_V,
  LINKER,
  PICTOGRAPHIC,
  PREPEND,
  SPACING_MARK,
} from './grapheme-data.ts'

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

/** 按 grapheme-data.ts 的编码还原区间（起止交替排列），返回「码点是否在其中」 */
function property(encoded: string): (cp: number) => boolean {
  const bounds: number[] = []
  let end = 0
  for (const entry of encoded.split(' ')) {
    const [gap = '', size = '0'] = entry.split('.')
    const from = end + Number.parseInt(gap, 36)
    end = from + Number.parseInt(size, 36)
    bounds.push(from, end)
  }
  return (cp) => {
    // 二分找第一个终点不小于 cp 的区间
    let low = 0
    let high = bounds.length / 2
    while (low < high) {
      const mid = (low + high) >> 1
      if ((bounds[mid * 2 + 1] as number) < cp) low = mid + 1
      else high = mid
    }
    return cp >= (bounds[low * 2] ?? Number.POSITIVE_INFINITY)
  }
}

const isControl = property(CONTROL)
const isExtend = property(EXTEND)
const isPrepend = property(PREPEND)
const isSpacingMark = property(SPACING_MARK)
const isL = property(HANGUL_L)
const isV = property(HANGUL_V)
const isT = property(HANGUL_T)
const isPictographic = property(PICTOGRAPHIC)
const isConsonant = property(CONSONANT)
const isLinker = property(LINKER)

function kindOf(cp: number): Kind {
  if (cp === 0x0d) return 'CR'
  if (cp === 0x0a) return 'LF'
  if (cp === 0x200d) return 'ZWJ'
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return 'RI'
  if (cp >= 0xac00 && cp <= 0xd7a3) return (cp - 0xac00) % 28 === 0 ? 'LV' : 'LVT'
  if (isExtend(cp)) return 'Extend'
  if (isControl(cp)) return 'Control'
  if (isPrepend(cp)) return 'Prepend'
  if (isSpacingMark(cp)) return 'SpacingMark'
  if (isL(cp)) return 'L'
  if (isV(cp)) return 'V'
  if (isT(cp)) return 'T'
  return 'Other'
}

/** 把文字切成扩展字形簇（与 Intl.Segmenter 的 grapheme 粒度一致） */
export function segmentGraphemes(text: string): string[] {
  const clusters: string[] = []
  let current = ''
  let prev: Kind | null = null
  // GB11：末尾是「象形符号 Extend*」或「象形符号 Extend* ZWJ」
  let emoji: 'none' | 'pictographic' | 'zwj' = 'none'
  // GB12/13：当前连续区旗符号个数
  let regional = 0
  // GB9c：辅音后已出现连接符（中间只有 Extend、连接符）
  let consonant = false
  let linked = false

  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0
    const kind = kindOf(cp)
    const pictographic = isPictographic(cp)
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
      else if (consonant && linked && isConsonant(cp)) join = true
      else if (emoji === 'zwj' && pictographic) join = true
      else if (prev === 'RI' && kind === 'RI' && regional % 2 === 1) join = true
    }
    if (!join && current) {
      clusters.push(current)
      current = ''
    }
    current += char

    // 更新跨字符的状态
    if (pictographic) emoji = 'pictographic'
    else if (emoji === 'pictographic' && kind === 'ZWJ') emoji = 'zwj'
    else if (!(emoji === 'pictographic' && kind === 'Extend')) emoji = 'none'

    regional = kind === 'RI' ? regional + 1 : 0

    // InCB=Extend 即 ZWNJ（U+200C）以外的 Extend 与 ZWJ（生成脚本核对过）
    if (isConsonant(cp)) {
      consonant = true
      linked = false
    } else if (consonant && isLinker(cp)) linked = true
    else if (!(consonant && (kind === 'ZWJ' || (kind === 'Extend' && cp !== 0x200c))))
      consonant = linked = false

    prev = kind
  }
  if (current) clusters.push(current)
  return clusters
}
