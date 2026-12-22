// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { m } from '../../../paraglide/messages.js'
import { formatDeadline } from '../format.ts'
import { RATES } from '../rates.ts'
import { Calculator } from './calculator.tsx'

// 计算器界面：非法输入不给价、限时价按时停用（openspec add-kling-cost-page design D2、D3）

const promo = { rate: 1500, endsAt: '2026-12-23T00:00:00Z', timeZone: 'UTC' }
const END = Date.parse(promo.endsAt)
/** fal 的转换只有限时价，没有标准价 */
const PROMO_ONLY = RATES.map((row) =>
  row.platform === 'fal' && row.mode === 'convert' ? { ...row, rate: null, promo } : row,
)

const result = () => screen.getByRole('status').textContent ?? ''
const choose = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
const dollars = m.kling_cost_result_unit_usd({ value: '' })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(END - 1_000)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Kling 网页账户', () => {
  it('扣分填非数字：直接生成与两步流程都只提示改正，不给零价、不说余额够用', () => {
    render(<Calculator />)
    choose(m.kling_cost_calc_source_web())
    fill(m.kling_cost_calc_clips_label(), '3')
    fill(m.kling_cost_calc_web_balance_label(), '0')
    fill(m.kling_cost_calc_web_credits_clip_label(), 'abc')
    expect(result()).toBe(`—${m.kling_cost_result_fix()}`)

    choose(m.kling_cost_calc_mode_upgrade())
    fill(m.kling_cost_calc_web_credits_draft_label(), '2')
    fill(m.kling_cost_calc_web_credits_convert_label(), 'abc')
    expect(result()).toBe(`—${m.kling_cost_result_fix()}`)

    fill(m.kling_cost_calc_web_credits_convert_label(), '')
    expect(result()).toBe(`—${m.kling_cost_empty_web()}`)
    fill(m.kling_cost_calc_web_credits_convert_label(), '6')
    expect(result()).toContain(m.kling_cost_result_unit_credits({ value: '24' }))
  })
})

describe('限时价', () => {
  const expired = m.kling_cost_promo_expired_no_standard({
    expires: formatDeadline(promo),
    platform: 'fal',
  })

  it('截止前可选转换；到截止时刻立即撤下金额、保留所选流程并指向来源', () => {
    render(<Calculator rates={PROMO_ONLY} />)
    choose(m.kling_cost_calc_mode_upgrade())
    expect(result()).toContain(dollars)
    act(() => vi.advanceTimersByTime(999))
    expect(result()).toContain(dollars)
    act(() => vi.advanceTimersByTime(1))
    expect(result()).not.toContain(dollars)
    expect(result()).toContain(expired)
    const convert = screen.getByRole('radio', { name: m.kling_cost_calc_mode_upgrade() })
    expect(convert.getAttribute('aria-checked')).toBe('true')

    // 换成别的流程后不再提供
    choose(m.kling_cost_calc_mode_draft())
    expect(screen.queryByRole('radio', { name: m.kling_cost_calc_mode_upgrade() })).toBeNull()
  })

  it('后台标签页的定时器没走，恢复可见时立即复算', () => {
    render(<Calculator rates={PROMO_ONLY} />)
    choose(m.kling_cost_calc_mode_upgrade())
    vi.setSystemTime(END + 5_000)
    expect(result()).toContain(dollars)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result()).not.toContain(dollars)
    expect(result()).toContain(expired)
  })
})
