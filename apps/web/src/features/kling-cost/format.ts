import { m } from '../../paraglide/messages.js'
import { type RateRow, type RateUnit, SCALE } from './rates.ts'

// 金额、单位与日期的显示。页面只有英文，数字与日期固定按 en-US，服务端与浏览器输出一致。

const number = (min: number, max: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max })
const cents = number(2, 2)
const perSecond = number(2, 4)
const plain = number(0, 2)
const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

/** 先对整数舍入再除，避免 0.3065 这类小数在二进制里偏小而少一分 */
const hundredths = (value: number) => Math.round(value / (SCALE / 100)) / 100

export const formatUsd = (value: number) =>
  m.kling_cost_result_unit_usd({ value: cents.format(hundredths(value)) })

/** 每秒费率保留到万分位（US$0.0613） */
export const formatUsdRate = (value: number) =>
  m.kling_cost_result_unit_usd({ value: perSecond.format(value / SCALE) })

/** 不带单位的数值：Units 固定两位，积分按实际 */
export const formatNumber = (value: number, unit: Exclude<RateUnit, 'usd'>) =>
  (unit === 'units' ? cents : plain).format(hundredths(value))

/** 带单位的金额 */
export function formatAmount(value: number, unit: RateUnit): string {
  if (unit === 'usd') return formatUsd(value)
  const text = formatNumber(value, unit)
  return unit === 'units'
    ? m.kling_cost_result_unit_units({ value: text })
    : m.kling_cost_result_unit_recraft({ value: text })
}

/** Kling 网页积分是访客手填的整数，不经万分之一换算 */
export const formatCredits = (value: number) =>
  value === 1
    ? m.kling_cost_result_unit_credits_one()
    : m.kling_cost_result_unit_credits({ value: formatCount(value) })

export const formatCount = (value: number) => plain.format(value)

/** 对比表单元格：单位写在行首，单元格里美元带符号、其余只写数字 */
export const formatCell = (value: number, unit: RateUnit) =>
  unit === 'usd' ? formatUsd(value) : formatNumber(value, unit)

export const formatRateCell = (value: number, unit: RateUnit) =>
  unit === 'usd' ? formatUsdRate(value) : formatNumber(value, unit)

/**
 * 整数分按商和余数格式化：大额除以 100 得到的浮点数会差一分，Firefox 116 以前传字符串也会先转成浮点数。
 * `formatter` 须固定两位小数，`value` 是非负整数
 */
function formatCents(formatter: Intl.NumberFormat, value: number): string {
  const rest = value % 100
  return formatter
    .formatToParts((value - rest) / 100)
    .map((part) => (part.type === 'fraction' ? String(rest).padStart(2, '0') : part.value))
    .join('')
}

/** 摊销金额，`value` 已经是分，不再舍入 */
export function formatMoney(value: number, currency: string): string {
  if (currency === 'USD') return m.kling_cost_result_unit_usd({ value: formatCents(cents, value) })
  return formatCents(
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    value,
  )
}

export const formatDate = (date: string) => day.format(new Date(`${date}T00:00:00Z`))

/** 限时价截止时刻，带时区 */
export const formatDeadline = (promo: NonNullable<RateRow['promo']>) =>
  new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: promo.timeZone,
    timeZoneName: 'short',
  }).format(new Date(promo.endsAt))

const MARK = '\u0000'

/** 「Per clip: {amount}」拆成标签与数值两栏时的标签部分；文字仍来自同一条消息 */
export const amountLabel = (message: (amount: string) => string) =>
  (message(MARK).split(MARK)[0] ?? '').replace(/:\s*$/, '')
