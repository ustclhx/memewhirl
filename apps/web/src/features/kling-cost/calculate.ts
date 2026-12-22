import { type RateRow, SCALE } from './rates.ts'

// 成本计算的纯函数（openspec add-kling-cost-page design D2、D3）：金额一律是万分之一单位的整数，显示时才舍入。

export type FieldError =
  | 'required'
  | 'whole'
  | 'negative'
  | 'min_one'
  | 'seconds_range'
  | 'too_large'
export type Parsed = { value: number; error?: undefined } | { value?: undefined; error: FieldError }

const DAY = 86_400_000
export const STALE_AFTER_DAYS = 7

/** 整数输入；`min` 为 1 时 0 报「至少 1」，为 0 时 0 有效 */
export function parseWhole(raw: string, min: 0 | 1): Parsed {
  const text = raw.trim()
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return { error: 'required' }
  const value = Number(text)
  if (value < 0) return { error: 'negative' }
  if (!Number.isInteger(value)) return { error: 'whole' }
  if (!Number.isSafeInteger(value)) return { error: 'too_large' }
  if (value < min) return { error: 'min_one' }
  return { value: Math.abs(value) }
}

/** 秒数：范围取自所选平台的费率行 */
export function parseSeconds(raw: string, range: { min: number; max: number }): Parsed {
  const parsed = parseWhole(raw, 0)
  if (parsed.error === 'required' || parsed.error === 'whole') return parsed
  if (parsed.error || parsed.value < range.min || parsed.value > range.max)
    return { error: 'seconds_range' }
  return parsed
}

/** 付费金额：可带小数，返回万分之一单位的整数 */
export function parseMoney(raw: string): Parsed {
  const text = raw.trim()
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return { error: 'required' }
  if (Number(text) < 0) return { error: 'negative' }
  const value = Math.round(Number(text) * SCALE)
  return Number.isSafeInteger(value) ? { value: Math.abs(value) } : { error: 'too_large' }
}

/** 乘积或和超出可精确表示的整数时返回 null */
const safe = (value: number) => (Number.isSafeInteger(value) ? value : null)

export interface Cost {
  /** 每条成片的草稿合计；没有草稿步骤时为 0 */
  drafts: number
  /** 每条成片的最后一步（直出或转换） */
  final: number
  perClip: number
  total: number
}

/**
 * 总额 = 条数 ×（每条草稿数 × 每份草稿 + 最后一步）。单价是「一次生成」的价格：
 * 按秒计费时先乘秒数，网页账户直接用每条扣分。溢出返回 null。
 */
export function cost({
  clips,
  drafts = 0,
  draftPrice = 0,
  finalPrice,
}: {
  clips: number
  drafts?: number
  draftPrice?: number
  finalPrice: number
}): Cost | null {
  const draftTotal = safe(drafts * draftPrice)
  if (draftTotal === null || safe(finalPrice) === null) return null
  const perClip = safe(draftTotal + finalPrice)
  if (perClip === null) return null
  const total = safe(clips * perClip)
  return total === null ? null : { drafts: draftTotal, final: finalPrice, perClip, total }
}

/** 余额能做几条、还缺多少；`perClip` 必须大于 0 */
export function balanceFit(balance: number, perClip: number, total: number) {
  return { covers: Math.floor(balance / perClip), missing: Math.max(0, total - balance) }
}

/** 自愿填写的摊销单价：付费金额 × 每条扣分 ÷ 付费积分，四舍五入到万分之一；溢出返回 null */
export function amortized(paid: number, perClip: number, paidCredits: number): number | null {
  const product = safe(paid * perClip)
  return product === null || paidCredits <= 0 ? null : Math.round(product / paidCredits)
}

export interface EffectiveRate {
  /** 当前应使用的费率；null 表示没有可用数值 */
  rate: number | null
  promo: 'none' | 'active' | 'expired'
}

/** `now` 为 null（服务端输出与水合前）时只用标准价：静态页不能声称限时价仍有效 */
export function effectiveRate(row: RateRow, now: number | null): EffectiveRate {
  if (!row.promo || now === null) return { rate: row.rate, promo: 'none' }
  return now < Date.parse(row.promo.endsAt)
    ? { rate: row.promo.rate, promo: 'active' }
    : { rate: row.rate, promo: 'expired' }
}

/** 核对日距今的整天数 */
export function daysSince(checkedAt: string, now: number): number {
  return Math.floor((now - Date.parse(`${checkedAt}T00:00:00Z`)) / DAY)
}

export function isStale(checkedAt: string, now: number | null): boolean {
  return now !== null && daysSince(checkedAt, now) > STALE_AFTER_DAYS
}
