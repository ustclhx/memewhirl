import { describe, expect, it } from 'vitest'
import { m } from '../../paraglide/messages.js'
import {
  amortizedCents,
  balanceFit,
  cost,
  daysSince,
  effectiveRate,
  isStale,
  nextRefresh,
  offersConvert,
  parseMoney,
  parseSeconds,
  parseWhole,
  webEstimate,
} from './calculate.ts'
import { formatAmount, formatMoney, formatUsd } from './format.ts'
import { findRate, type PlatformId, RATES, type RateRow } from './rates.ts'

const rate = (platform: PlatformId, mode: RateRow['mode'], resolution: RateRow['resolution']) => {
  const value = findRate(RATES, platform, mode, resolution)?.rate
  if (value == null) throw new Error(`缺少费率 ${platform} ${mode} ${resolution}`)
  return value
}

const usd = (value: string) => m.kling_cost_result_unit_usd({ value })

describe('成本公式', () => {
  it('fal 5 秒两份草稿加一次转换：一条 $1.89，两条 $3.78', () => {
    const price = {
      drafts: 2,
      draftPrice: rate('fal', 'direct', '480p') * 5,
      finalPrice: rate('fal', 'convert', '1080p') * 5,
    }
    const one = cost({ clips: 1, ...price })
    expect(one).toMatchObject({ drafts: 6_600, final: 12_300, perClip: 18_900, total: 18_900 })
    expect(formatUsd(one?.total ?? 0)).toBe(usd('1.89'))
    expect(formatUsd(cost({ clips: 2, ...price })?.total ?? 0)).toBe(usd('3.78'))
  })

  it('接口 Units 同一场景每条 12.05，Recraft 10 秒高清 440 分', () => {
    const units = cost({
      clips: 2,
      drafts: 2,
      draftPrice: rate('kling-api', 'direct', '480p') * 5,
      finalPrice: rate('kling-api', 'convert', '1080p') * 5,
    })
    expect(formatAmount(units?.perClip ?? 0, 'units')).toBe(
      m.kling_cost_result_unit_units({ value: '12.05' }),
    )
    expect(formatAmount(units?.total ?? 0, 'units')).toBe(
      m.kling_cost_result_unit_units({ value: '24.10' }),
    )
    const recraft = rate('recraft', 'direct', '1080p') * 10
    expect(formatAmount(recraft, 'recraft')).toBe(
      m.kling_cost_result_unit_recraft({ value: '440' }),
    )
  })

  it('先累加再舍入：Venice 5 秒 $0.31，45 秒 $2.76，45 秒高清 $11.08', () => {
    const draft = rate('venice', 'direct', '480p')
    expect(formatUsd(draft * 5)).toBe(usd('0.31'))
    expect(formatUsd(draft * 45)).toBe(usd('2.76'))
    expect(formatUsd(rate('venice', 'direct', '1080p') * 45)).toBe(usd('11.08'))
  })

  it('余额 29、每条 10、做 3 条：能做 2 条、缺 1 分；零余额与刚好够也对', () => {
    const total = cost({ clips: 3, finalPrice: 10 })?.total ?? 0
    expect(balanceFit(29, 10, total)).toEqual({ covers: 2, missing: 1 })
    expect(balanceFit(0, 10, total)).toEqual({ covers: 0, missing: 30 })
    expect(balanceFit(30, 10, total)).toEqual({ covers: 3, missing: 0 })
  })

  it('摊销 12 美元 300 积分、每条 10 分为 $0.40；付费积分为 0 不计算', () => {
    const value = amortizedCents(parseMoney('12.00').value ?? 0, 10, 300)
    expect(formatMoney(value ?? 0, 'USD')).toBe(usd('0.40'))
    expect(amortizedCents(120_000, 10, 0)).toBeNull()
  })

  it('摊销只在显示精度舍入一次：US$0.00495 不进成一分，US$0.005 进一分', () => {
    expect(amortizedCents(parseMoney('1.98').value ?? 0, 1, 400)).toBe(0)
    expect(amortizedCents(parseMoney('2').value ?? 0, 1, 400)).toBe(1)
  })

  it('乘积溢出返回 null，不给出不精确的金额', () => {
    expect(cost({ clips: Number.MAX_SAFE_INTEGER, finalPrice: 2 })).toBeNull()
    expect(cost({ clips: 1, drafts: 2 ** 52, draftPrice: 4, finalPrice: 1 })).toBeNull()
    expect(amortizedCents(Number.MAX_SAFE_INTEGER, 1000, 1)).toBeNull()
    // 中间乘积超界但结果可精确表示时照常给出
    expect(amortizedCents(Number.MAX_SAFE_INTEGER, 100, Number.MAX_SAFE_INTEGER)).toBe(1)
  })

  it('大额摊销按整数分显示，不因浮点数差一分', () => {
    const value = amortizedCents(parseMoney('900719925474.0991').value ?? 0, 98, 1) ?? 0
    expect(formatMoney(value, 'USD')).toBe(usd('88,270,552,696,461.71'))
    // 货币代码与数值之间是不换行空格
    expect(formatMoney(value, 'EUR')).toBe('EUR\u00a088,270,552,696,461.71')
    expect(formatMoney(5, 'USD')).toBe(usd('0.05'))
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

  it('按十进制字符串判断：极小的小数不当成整数，金额不受浮点误差影响', () => {
    expect(parseWhole('1.0000000000000001', 1).error).toBe('whole')
    expect(parseWhole('-0.0000000000000000001', 0).error).toBe('negative')
    expect(parseWhole('007.00', 1)).toEqual({ value: 7 })
    expect(parseWhole('-0', 0)).toEqual({ value: 0 })
    expect(parseWhole('9007199254740991', 1)).toEqual({ value: Number.MAX_SAFE_INTEGER })
    expect(parseWhole('9007199254740993', 1).error).toBe('too_large')
    expect(parseMoney('0.00015')).toEqual({ value: 2 })
    expect(parseMoney('0.00014999999999999999999')).toEqual({ value: 1 })
    expect(parseMoney('.5')).toEqual({ value: 5_000 })
    expect(parseMoney('900719925474.0992').error).toBe('too_large')
    for (const raw of ['.', '1e3', '1,5', '٣']) expect(parseMoney(raw).error, raw).toBe('required')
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

describe('网页账户手填', () => {
  const filled = { clips: '3', drafts: '2', balance: '0' }

  it('直接生成：扣分填非数字为非法、留空为未填，都不给出金额与余额', () => {
    for (const bad of ['abc', '0', '-1', '1.5', '99999999999999999999'])
      expect(webEstimate({ ...filled, steps: [bad] }), bad).toBe('invalid')
    for (const blank of ['', '  ']) expect(webEstimate({ ...filled, steps: [blank] })).toBe('blank')
  })

  it('草稿转高清：任一步非法都不漏算；另一项还没填时也先报非法', () => {
    expect(webEstimate({ ...filled, steps: ['abc', '6'] })).toBe('invalid')
    expect(webEstimate({ ...filled, steps: ['2', 'abc'] })).toBe('invalid')
    expect(webEstimate({ ...filled, steps: ['', 'abc'] })).toBe('invalid')
    expect(webEstimate({ ...filled, steps: ['2', ''] })).toBe('blank')
    expect(webEstimate({ ...filled, drafts: '', steps: ['2', '6'] })).toBe('invalid')
  })

  it('条数或余额非法为 invalid，余额留空为 blank；都合法才计算', () => {
    expect(webEstimate({ ...filled, clips: '', steps: ['10'] })).toBe('invalid')
    expect(webEstimate({ ...filled, balance: 'abc', steps: ['10'] })).toBe('invalid')
    expect(webEstimate({ ...filled, balance: '', steps: ['10'] })).toBe('blank')
    // 直接生成时草稿数不参与
    expect(webEstimate({ ...filled, drafts: 'abc', steps: ['10'] })).toMatchObject({
      cost: { total: 30 },
      balance: 0,
    })
    expect(webEstimate({ ...filled, steps: ['2', '6'] })).toMatchObject({
      cost: { drafts: 4, final: 6, perClip: 10, total: 30 },
    })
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

  it('转换按有效价提供：限时价有效时可选，到点且没有标准价时不可选', () => {
    const only = {
      ...row,
      platform: 'fal',
      mode: 'convert',
      resolution: '1080p',
      rate: null,
    } as const
    expect(offersConvert([only], 'fal', end - 1)).toBe(true)
    expect(offersConvert([only], 'fal', end)).toBe(false)
    expect(offersConvert([only], 'fal', null)).toBe(false)
    expect(offersConvert([{ ...only, rate: 660 }], 'fal', end)).toBe(true)
    expect(offersConvert([only], 'venice', end - 1)).toBe(false)
  })

  it('下次刷新：每分钟一次，截止时刻更近时正好等到截止', () => {
    expect(nextRefresh([row], end - 90_000)).toBe(60_000)
    expect(nextRefresh([row], end - 1_000)).toBe(1_000)
    expect(nextRefresh([row], end)).toBe(60_000)
    expect(nextRefresh([], end)).toBe(60_000)
  })

  it('核对日满 7 天不提示，超过 7 天提示', () => {
    expect(daysSince('2026-12-22', Date.UTC(2026, 11, 29, 23))).toBe(7)
    expect(isStale('2026-12-22', Date.UTC(2026, 11, 29, 23))).toBe(false)
    expect(isStale('2026-12-22', Date.UTC(2026, 11, 30))).toBe(true)
    expect(isStale('2026-12-22', null)).toBe(false)
  })
})
