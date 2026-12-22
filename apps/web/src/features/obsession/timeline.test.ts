import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { segmentGraphemes } from './graphemes.ts'
import { cleanLetter, cleanText, graphemeCount, TEXT_MAX } from './input.ts'
import {
  BPM_MAX,
  BPM_MIN,
  bpmAt,
  EXPORT_SECONDS,
  exportBlinkAt,
  exportProgressAt,
  interpolateKeys,
  LEVELS,
  lerpPath,
  levelAt,
  NODES,
  RAMP_SECONDS,
} from './timeline.ts'

describe('滑块时间轴', () => {
  it('等级取最近的节点，正好在中间时取后一个', () => {
    for (const [index, node] of NODES.entries()) expect(levelAt(node)).toBe(LEVELS[index])
    expect(levelAt(6)).toBe(LEVELS[0])
    expect(levelAt(7)).toBe(LEVELS[1])
    expect(levelAt(-5)).toBe(LEVELS[0])
    expect(levelAt(140)).toBe(LEVELS[7])
  })

  it('心率从 62 到 196，按 round(62 + 1.34p)', () => {
    expect(bpmAt(0)).toBe(BPM_MIN)
    expect(bpmAt(100)).toBe(BPM_MAX)
    expect(bpmAt(50)).toBe(129)
  })

  it('成片进度 7 秒内平滑升到目标，最后 1 秒停住', () => {
    expect(exportProgressAt(0, 100)).toBe(0)
    expect(exportProgressAt(RAMP_SECONDS / 2, 100)).toBe(50)
    expect(exportProgressAt(RAMP_SECONDS, 80)).toBe(80)
    expect(exportProgressAt(EXPORT_SECONDS, 80)).toBe(80)
    expect(exportProgressAt(1, 100)).toBeLessThan(exportProgressAt(2, 100))
  })

  it('成片只在目标为 0 时、前 7 秒内眨眼', () => {
    const blinks = (target: number) =>
      Array.from({ length: 80 }, (_, frame) => exportBlinkAt(frame / 10, target))
    expect(blinks(50).every((value) => value === 0)).toBe(true)
    expect(blinks(0).some((value) => value > 0)).toBe(true)
    expect(
      blinks(0)
        .slice(70)
        .every((value) => value === 0),
    ).toBe(true)
  })

  it('节点上取到原关键帧，节点之间按数字插值', () => {
    const keys = NODES.map((node) => ({ x: node, d: `M${node} 0L10 ${node}` }))
    for (const [index, node] of NODES.entries())
      expect(interpolateKeys(keys, node)).toEqual(keys[index])
    const mid = interpolateKeys(keys, 7)
    expect(mid.x).toBeGreaterThan(0)
    expect(mid.x).toBeLessThan(14)
    expect(lerpPath('M0 0L10 10', 'M10 20L30 10', 0.5)).toBe('M5 10L20 10')
  })

  it('没有 Intl.Segmenter 时计数按需加载回退', async () => {
    vi.stubGlobal('Intl', {})
    vi.resetModules()
    try {
      const fresh = await import('./input.ts')
      await vi.waitFor(() => expect(fresh.graphemeCount('\u{1F469}\u200D\u{1F469}')).toBe(1))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('旧浏览器回退通过 Unicode 16 官方 GraphemeBreakTest', () => {
    // 每行形如「÷ 0020 × 0308 ÷ # 说明」，÷ 处断开
    const lines = readFileSync(new URL('./GraphemeBreakTest.txt', import.meta.url), 'utf8')
      .split('\n')
      .map((line) => line.split('#')[0]?.trim() ?? '')
      .filter(Boolean)
    expect(lines.length).toBeGreaterThan(1000)
    const failed = lines.filter((line) => {
      const expected = line
        .split('÷')
        .map((cluster) => cluster.trim())
        .filter(Boolean)
        .map((cluster) =>
          String.fromCodePoint(...cluster.split('×').map((hex) => Number.parseInt(hex, 16))),
        )
      return JSON.stringify(segmentGraphemes(expected.join(''))) !== JSON.stringify(expected)
    })
    expect(failed).toEqual([])
  })
})

describe('访客输入清理', () => {
  it('文字按字形簇截到上限，去掉控制符与双向控制符', () => {
    expect(TEXT_MAX).toBe(12)
    expect(cleanText('a\u202Eb\u0000c')).toBe('abc')
    expect(graphemeCount(cleanText('👩‍👩‍👧'.repeat(20)))).toBe(TEXT_MAX)
    expect(cleanText('  two   words')).toBe('two words')
  })

  it('首字母只留最后一个字母并大写', () => {
    expect(cleanLetter('ab')).toBe('B')
    expect(cleanLetter('1!')).toBe('')
    expect(cleanLetter('é')).toBe('É')
    // 组合字母算一个字母，大写后仍是一个字形
    expect(cleanLetter('xe\u0301')).toBe('E\u0301')
    // 大写会变成两个字母（ß → SS）时保留原字母
    expect(cleanLetter('ß')).toBe('ß')
    expect(graphemeCount(cleanLetter('ß'))).toBe(1)
  })

  it('没有 Intl.Segmenter 时按 Unicode 字形簇规则切分，结果与原生分词一致', () => {
    const native = new Intl.Segmenter('en', { granularity: 'grapheme' })
    const samples = [
      // 韩文分解写法（初声 + 中声 + 终声）与预组合音节
      '\u1112\u1161\u11AB',
      '한국어\u1100\u1161',
      // 天城文、孟加拉文连写辅音（GB9c）与带元音符号的音节
      'क्ष',
      'क्षत्रिय',
      'ক্ষমা',
      'नमस्ते',
      // 泰文 SARA AM、组合重音、换行
      'กำลัง',
      'e\u0301a\r\nb',
      // 组合表情、肤色、国旗、标签序列旗帜、变体选择符
      '👩‍👩‍👧x',
      '👍🏽🇨🇦🇯🇵🇺',
      '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}',
      '❤️ok',
      'Taco Tuesday',
    ]
    for (const sample of samples)
      expect(segmentGraphemes(sample), sample).toEqual(
        Array.from(native.segment(sample), (part) => part.segment),
      )
    expect(segmentGraphemes('\u1112\u1161\u11AB'.normalize('NFD'))).toHaveLength(1)
    expect(segmentGraphemes('क्ष')).toHaveLength(1)
    // GB7：U+16D63、U+16D67 在 Unicode 16 里都是 V
    expect(segmentGraphemes('\u{16D63}\u{16D67}')).toHaveLength(1)
    // GB11：ZWJ 后接 FE0F 就断了表情序列，下一个 ZWJ 不能再连表情
    expect(segmentGraphemes('\u{1F469}\u200D\uFE0F\u200D\u{1F469}')).toEqual([
      '\u{1F469}\u200D\uFE0F\u200D',
      '\u{1F469}',
    ])
  })

  it('没有 Intl.Segmenter 时计数按需加载回退', async () => {
    vi.stubGlobal('Intl', {})
    vi.resetModules()
    try {
      const fresh = await import('./input.ts')
      await vi.waitFor(() => expect(fresh.graphemeCount('\u{1F469}\u200D\u{1F469}')).toBe(1))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('旧浏览器回退通过 Unicode 16 官方 GraphemeBreakTest', () => {
    // 每行形如「÷ 0020 × 0308 ÷ # 说明」，÷ 处断开
    const lines = readFileSync(new URL('./GraphemeBreakTest.txt', import.meta.url), 'utf8')
      .split('\n')
      .map((line) => line.split('#')[0]?.trim() ?? '')
      .filter(Boolean)
    expect(lines.length).toBeGreaterThan(1000)
    const failed = lines.filter((line) => {
      const expected = line
        .split('÷')
        .map((cluster) => cluster.trim())
        .filter(Boolean)
        .map((cluster) =>
          String.fromCodePoint(...cluster.split('×').map((hex) => Number.parseInt(hex, 16))),
        )
      return JSON.stringify(segmentGraphemes(expected.join(''))) !== JSON.stringify(expected)
    })
    expect(failed).toEqual([])
  })
})
