import { findRate, type PlatformId, type RateRow, SCALE } from './rates.ts'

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

interface Decimal {
  negative: boolean
  /** 去掉前导零的整数部分，零为 '0' */
  whole: string
  /** 去掉末尾零的小数部分，没有时为空串 */
  fraction: string
}

/** 十进制字符串拆成整数与小数部分。不先转浮点：1.0000000000000001 转成数字就等于 1 */
function decimal(raw: string): Decimal | null {
  const match = /^([+-]?)(?:(\d+)\.?(\d*)|\.(\d+))$/.exec(raw.trim())
  if (!match) return null
  const whole = (match[2] ?? '').replace(/^0+/, '') || '0'
  const fraction = (match[3] ?? match[4] ?? '').replace(/0+$/, '')
  return { negative: match[1] === '-' && !(whole === '0' && fraction === ''), whole, fraction }
}

/** 整数输入；`min` 为 1 时 0 报「至少 1」，为 0 时 0 有效 */
export function parseWhole(raw: string, min: 0 | 1): Parsed {
  const parts = decimal(raw)
  if (!parts) return { error: 'required' }
  if (parts.negative) return { error: 'negative' }
  if (parts.fraction !== '') return { error: 'whole' }
  const value = Number(parts.whole)
  if (!Number.isSafeInteger(value)) return { error: 'too_large' }
  if (value < min) return { error: 'min_one' }
  return { value }
}

/** 秒数：范围取自所选平台的费率行 */
export function parseSeconds(raw: string, range: { min: number; max: number }): Parsed {
  const parsed = parseWhole(raw, 0)
  if (parsed.error === 'required' || parsed.error === 'whole') return parsed
  if (parsed.error || parsed.value < range.min || parsed.value > range.max)
    return { error: 'seconds_range' }
  return parsed
}

const MONEY_DIGITS = String(SCALE).length - 1

/** 付费金额：可带小数，返回万分之一单位的整数；更细的小数看下一位四舍五入 */
export function parseMoney(raw: string): Parsed {
  const parts = decimal(raw)
  if (!parts) return { error: 'required' }
  if (parts.negative) return { error: 'negative' }
  const kept = Number(parts.whole + parts.fraction.slice(0, MONEY_DIGITS).padEnd(MONEY_DIGITS, '0'))
  const value = kept + ((parts.fraction[MONEY_DIGITS] ?? '0') >= '5' ? 1 : 0)
  return Number.isSafeInteger(value) ? { value } : { error: 'too_large' }
}

/** 选填或待填的输入：空白不算错，填了但不合法才算 */
export const entryError = (raw: string, parsed: Parsed): FieldError | undefined =>
  raw.trim() === '' ? undefined : parsed.error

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

/**
 * 网页账户的估算，输入是访客手填的原文。`steps` 依次是每一步的扣分：直出或草稿一项，草稿转高清两项。
 * 有非法输入时为 invalid，都合法但还没填全时为 blank；只有全部解析为合法值才计算，缺的值不用 0 顶替。
 */
export function webEstimate({
  clips,
  drafts,
  steps,
  balance,
}: {
  clips: string
  drafts: string
  steps: readonly [string] | readonly [string, string]
  balance: string
}): 'invalid' | 'blank' | { cost: Cost | null; balance: number } {
  const count = parseWhole(clips, 1)
  const perClip = steps.length === 2 ? parseWhole(drafts, 1) : { value: 1 }
  const first = parseWhole(steps[0], 1)
  const second = steps[1] === undefined ? undefined : parseWhole(steps[1], 1)
  const left = parseWhole(balance, 0)
  if (
    count.value === undefined ||
    perClip.value === undefined ||
    entryError(steps[0], first) ||
    (second && entryError(steps[1] ?? '', second)) ||
    entryError(balance, left)
  )
    return 'invalid'
  if (
    first.value === undefined ||
    left.value === undefined ||
    (second && second.value === undefined)
  )
    return 'blank'
  return {
    cost: cost(
      second?.value === undefined
        ? { clips: count.value, finalPrice: first.value }
        : {
            clips: count.value,
            drafts: perClip.value,
            draftPrice: first.value,
            finalPrice: second.value,
          },
    ),
    balance: left.value,
  }
}

/**
 * 自愿填写的摊销单价：付费金额 × 每条扣分 ÷ 付费积分，返回分（百分之一单位）。
 * 分子分母保持整数，只在这里舍入一次：先舍入到万分之一再舍入到分会多报一分。
 */
export function amortizedCents(paid: number, perClip: number, paidCredits: number): number | null {
  if (paidCredits <= 0) return null
  const numerator = BigInt(paid) * BigInt(perClip)
  const denominator = BigInt(paidCredits) * BigInt(SCALE / 100)
  return safe(Number((2n * numerator + denominator) / (2n * denominator)))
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

/** 有转换费率（标准价或仍有效的限时价）的平台才提供「草稿转 1080p」 */
export function offersConvert(rates: readonly RateRow[], platform: PlatformId, now: number | null) {
  const row = findRate(rates, platform, 'convert', '1080p')
  return row !== undefined && effectiveRate(row, now).rate !== null
}

const REFRESH = 60_000

/** 下次重新取时间的等待毫秒数：每分钟一次，有限时价在此之前截止就正好在截止时刻 */
export function nextRefresh(rates: readonly RateRow[], now: number): number {
  const deadlines = rates.flatMap((row) => (row.promo ? [Date.parse(row.promo.endsAt) - now] : []))
  return Math.min(REFRESH, ...deadlines.filter((wait) => wait > 0))
}

/** 核对日距今的整天数 */
export function daysSince(checkedAt: string, now: number): number {
  return Math.floor((now - Date.parse(`${checkedAt}T00:00:00Z`)) / DAY)
}

export function isStale(checkedAt: string, now: number | null): boolean {
  return now !== null && daysSince(checkedAt, now) > STALE_AFTER_DAYS
}
