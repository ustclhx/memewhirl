import { describe, expect, it } from 'vitest'
import {
  amortized,
  balanceFit,
  cost,
  daysSince,
  effectiveRate,
  isStale,
  parseMoney,
  parseSeconds,
  parseWhole,
} from './calculate.ts'
import { formatAmount, formatMoney, formatUsd } from './format.ts'
import { findRate, type PlatformId, RATES, type RateRow } from './rates.ts'

const rate = (platform: PlatformId, mode: RateRow['mode'], resolution: RateRow['resolution']) => {
  const value = findRate(RATES, platform, mode, resolution)?.rate
  if (value == null) throw new Error(`缺少费率 ${platform} ${mode} ${resolution}`)
  return value
}

describe('成本公式', () => {
  it('fal 5 秒两份草稿加一次转换：一条 $1.89，两条 $3.78', () => {
    const price = {
      drafts: 2,
      draftPrice: rate('fal', 'direct', '480p') * 5,
      finalPrice: rate('fal', 'convert', '1080p') * 5,
    }
    const one = cost({ clips: 1, ...price })
    expect(one).toMatchObject({ drafts: 6_600, final: 12_300, perClip: 18_900, total: 18_900 })
    expect(formatUsd(one?.total ?? 0)).toBe('US$1.89')
    expect(formatUsd(cost({ clips: 2, ...price })?.total ?? 0)).toBe('US$3.78')
  })

  it('接口 Units 同一场景每条 12.05，Recraft 10 秒高清 440 分', () => {
    const units = cost({
      clips: 2,
      drafts: 2,
      draftPrice: rate('kling-api', 'direct', '480p') * 5,
      finalPrice: rate('kling-api', 'convert', '1080p') * 5,
    })
    expect(formatAmount(units?.perClip ?? 0, 'units')).toBe('12.05 Units')
    expect(formatAmount(units?.total ?? 0, 'units')).toBe('24.10 Units')
    const recraft = rate('recraft', 'direct', '1080p') * 10
    expect(formatAmount(recraft, 'recraft')).toBe('440 Recraft credits')
  })

  it('先累加再舍入：Venice 5 秒 $0.31，45 秒 $2.76，45 秒高清 $11.08', () => {
    const draft = rate('venice', 'direct', '480p')
    expect(formatUsd(draft * 5)).toBe('US$0.31')
    expect(formatUsd(draft * 45)).toBe('US$2.76')
    expect(formatUsd(rate('venice', 'direct', '1080p') * 45)).toBe('US$11.08')
  })

  it('余额 29、每条 10、做 3 条：能做 2 条、缺 1 分；零余额与刚好够也对', () => {
    const total = cost({ clips: 3, finalPrice: 10 })?.total ?? 0
    expect(balanceFit(29, 10, total)).toEqual({ covers: 2, missing: 1 })
    expect(balanceFit(0, 10, total)).toEqual({ covers: 0, missing: 30 })
    expect(balanceFit(30, 10, total)).toEqual({ covers: 3, missing: 0 })
  })

  it('摊销 12 美元 300 积分、每条 10 分为 $0.40；付费积分为 0 不计算', () => {
    const value = amortized(parseMoney('12.00').value ?? 0, 10, 300)
    expect(formatMoney(value ?? 0, 'USD')).toBe('US$0.40')
    expect(amortized(120_000, 10, 0)).toBeNull()
  })

  it('乘积溢出返回 null，不给出不精确的金额', () => {
    expect(cost({ clips: Number.MAX_SAFE_INTEGER, finalPrice: 2 })).toBeNull()
    expect(cost({ clips: 1, drafts: 2 ** 52, draftPrice: 4, finalPrice: 1 })).toBeNull()
    expect(amortized(Number.MAX_SAFE_INTEGER, 10, 1)).toBeNull()
  })
})

describe('输入校验', () => {
  it('空值、非数字、负数、小数、零、过大各有原因；零余额有效', () => {
    expect(parseWhole('', 1).error).toBe('required')
    expect(parseWhole('abc', 1).error).toBe('required')
    expect(parseWhole('-1', 1).error).toBe('negative')
    expect(parseWhole('1.5', 1).error).toBe('whole')
    expect(parseWhole('0', 1).error).toBe('min_one')
    expect(parseWhole('99999999999999999999', 1).error).toBe('too_large')
    expect(parseWhole(' 0 ', 0)).toEqual({ value: 0 })
    expect(parseMoney('-0.5').error).toBe('negative')
    expect(parseMoney('12.5')).toEqual({ value: 125_000 })
  })

  it('秒数 3 与 45 有效，2 与 46 越界，小数要求整数', () => {
    const range = { min: 3, max: 45 }
    expect(parseSeconds('3', range)).toEqual({ value: 3 })
    expect(parseSeconds('45', range)).toEqual({ value: 45 })
    for (const raw of ['2', '46', '0', '-3', '99999999999999999999'])
      expect(parseSeconds(raw, range).error, raw).toBe('seconds_range')
    expect(parseSeconds('5.5', range).error).toBe('whole')
    expect(parseSeconds('', range).error).toBe('required')
  })
})

describe('时效', () => {
  const row = {
    ...(RATES[0] as RateRow),
    rate: 660,
    promo: { rate: 300, endsAt: '2026-12-22T00:00:00-08:00', timeZone: 'America/Los_Angeles' },
  }
  const end = Date.UTC(2026, 11, 22, 8)

  it('限时价截止前套用、到点停用改标准价；没有标准价时不给数值；水合前不套用', () => {
    expect(effectiveRate(row, end - 1)).toEqual({ rate: 300, promo: 'active' })
    expect(effectiveRate(row, end)).toEqual({ rate: 660, promo: 'expired' })
    expect(effectiveRate({ ...row, rate: null }, end)).toEqual({ rate: null, promo: 'expired' })
    expect(effectiveRate(row, null)).toEqual({ rate: 660, promo: 'none' })
  })

  it('核对日满 7 天不提示，超过 7 天提示', () => {
    expect(daysSince('2026-12-22', Date.UTC(2026, 11, 29, 23))).toBe(7)
    expect(isStale('2026-12-22', Date.UTC(2026, 11, 29, 23))).toBe(false)
    expect(isStale('2026-12-22', Date.UTC(2026, 11, 30))).toBe(true)
    expect(isStale('2026-12-22', null)).toBe(false)
  })
})
