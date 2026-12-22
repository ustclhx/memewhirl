// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 旧浏览器（没有 Intl.Segmenter）：回退分词还在加载、加载失败、加载完成时气泡文字与首字母的表现

const Segmenter = Intl.Segmenter
const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'
// 11 个数字加分解写法的 é：按码点截到 12 会丢掉重音
const accented = '12345678901e\u0301'

/** 控制回退模块何时到达、是否失败 */
async function load() {
  let arrive = () => {}
  let fail = () => {}
  const gate = new Promise<void>((resolve, reject) => {
    arrive = resolve
    fail = () => reject(new Error('404'))
  })
  vi.doMock('./graphemes.ts', async () => {
    await gate
    return vi.importActual('./graphemes.ts')
  })
  const input = await import('./input.ts')
  const { useCleanInput } = await import('./ui/use-clean-input.ts')
  return { input, useCleanInput, arrive, fail }
}

beforeEach(() => {
  Reflect.deleteProperty(Intl, 'Segmenter')
  vi.resetModules()
})
afterEach(() => {
  cleanup()
  vi.doUnmock('./graphemes.ts')
  Object.assign(Intl, { Segmenter })
})

describe('旧浏览器分词回退的加载过程', () => {
  for (const [title, broken] of [
    ['回退还没到时气泡文字与首字母不拆开组合字', false],
    ['回退取不到时气泡文字与首字母不拆开组合字', true],
  ] as const)
    it(title, async () => {
      const { input, fail } = await load()
      if (broken) {
        fail()
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      expect(input.cleanText(accented)).toBe(accented)
      expect(input.cleanText(family.repeat(4))).toBe(family.repeat(4))
      expect(input.graphemeCount(family.repeat(4))).toBe(4)
      expect(input.cleanLetter('xe\u0301')).toBe('E\u0301')
    })

  it('加载完成后按保留的原始输入重新截断与计数', async () => {
    const { input, useCleanInput, arrive } = await load()
    // 简化规则与完整规则结果不同的输入：前置符 U+0600 与后面的字符同属一簇
    const prepend = '\u0600a'
    const text = renderHook(() => useCleanInput('', input.cleanText))
    const letter = renderHook(() => useCleanInput('', input.cleanLetter))
    act(() => {
      text.result.current[1](prepend.repeat(12))
      letter.result.current[1]('b\u0600a')
    })
    expect(text.result.current[0]).toBe(prepend.repeat(6))
    expect(letter.result.current[0]).toBe('A')

    await act(async () => {
      arrive()
      await vi.waitFor(() => expect(input.graphemeCount(prepend)).toBe(1))
    })
    expect(text.result.current[0]).toBe(prepend.repeat(12))
    expect(input.graphemeCount(text.result.current[0])).toBe(12)
    // 「\u0600a」整簇不是单个字母，最后一个字母变回 b
    expect(letter.result.current[0]).toBe('B')
  })
})
