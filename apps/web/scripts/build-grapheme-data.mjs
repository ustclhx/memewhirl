// 生成 src/features/obsession/grapheme-data.ts（旧浏览器字形簇回退用的 Unicode 属性区间）。
// 用法：node scripts/build-grapheme-data.mjs <dir>，目录里放同一版本 UCD 的
// GraphemeBreakProperty.txt、emoji-data.txt、DerivedCoreProperties.txt。换版本时同时换 GraphemeBreakTest.txt。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) throw new Error('缺少 UCD 目录参数')

/** 某属性值的码点区间，合并相邻段 */
function ranges(file, ...fields) {
  const found = []
  for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
    const [codes, ...values] = line
      .split('#')[0]
      .split(';')
      .map((part) => part.trim())
    if (values.join(';') !== fields.join(';')) continue
    const [from, to = from] = codes.split('..').map((hex) => Number.parseInt(hex, 16))
    found.push([from, to])
  }
  if (found.length === 0) throw new Error(`${file} 里没有 ${fields.join(';')}`)
  found.sort((a, b) => a[0] - b[0])
  const merged = [found[0]]
  for (const [from, to] of found.slice(1)) {
    const last = merged[merged.length - 1]
    if (from <= last[1] + 1) last[1] = Math.max(last[1], to)
    else merged.push([from, to])
  }
  return merged
}

/** 逐段记「与上一段末尾的距离[.段长减一]」，36 进制 */
function encode(list) {
  let end = 0
  return list
    .map(([from, to]) => {
      const gap = (from - end).toString(36)
      end = to
      return to > from ? `${gap}.${(to - from).toString(36)}` : gap
    })
    .join(' ')
}

const breakProperty = (value) => ranges('GraphemeBreakProperty.txt', value)
const tables = {
  CONTROL: breakProperty('Control'),
  EXTEND: breakProperty('Extend'),
  PREPEND: breakProperty('Prepend'),
  SPACING_MARK: breakProperty('SpacingMark'),
  HANGUL_L: breakProperty('L'),
  HANGUL_V: breakProperty('V'),
  HANGUL_T: breakProperty('T'),
  PICTOGRAPHIC: ranges('emoji-data.txt', 'Extended_Pictographic'),
  CONSONANT: ranges('DerivedCoreProperties.txt', 'InCB', 'Consonant'),
  LINKER: ranges('DerivedCoreProperties.txt', 'InCB', 'Linker'),
}

// 回退实现把「ZWNJ 以外的 Extend 与 ZWJ」当作 InCB=Extend，这里核对新版本数据仍然如此
const expand = (list) =>
  list.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i))
const linkers = new Set(expand(tables.LINKER))
const derived = [...expand(tables.EXTEND), 0x200d].filter((cp) => cp !== 0x200c && !linkers.has(cp))
const official = new Set(expand(ranges('DerivedCoreProperties.txt', 'InCB', 'Extend')))
if (derived.length !== official.size || !derived.every((cp) => official.has(cp)))
  throw new Error('InCB=Extend 不再能由 Extend 与 ZWJ 推出，需要单独生成')

const version = readFileSync(join(dir, 'GraphemeBreakProperty.txt'), 'utf8').match(
  /GraphemeBreakProperty-([\d.]+)\.txt/,
)?.[1]
const out = [
  `// 由 scripts/build-grapheme-data.mjs 从 Unicode ${version} 数据生成，不要手改。`,
  '// 数据 © 2024 Unicode, Inc.，许可见 https://www.unicode.org/terms_of_use.html',
  '',
  ...Object.entries(tables).map(([name, list]) => `export const ${name} =\n  '${encode(list)}'`),
  '',
].join('\n')
writeFileSync(join(import.meta.dirname, '../src/features/obsession/grapheme-data.ts'), out)
