import { m } from '../../paraglide/messages.js'
import { formatDate, formatNumber, formatUsd } from './format.ts'
import { findRate, type PlatformId, RATES, type RateRow, type Resolution } from './rates.ts'

/** 直出一条的标准价；该行没有已确认费率时为 null */
export function clipPrice(
  rates: readonly RateRow[],
  platform: PlatformId,
  resolution: Resolution,
  seconds: number,
): number | null {
  const rate = findRate(rates, platform, 'direct', resolution)?.rate ?? null
  return rate === null ? null : rate * seconds
}

/** 「5 秒多少钱」：依赖某平台费率的句子，在该费率未确认时整句不显示 */
export function fiveSecondAnswer(rates: readonly RateRow[]): string {
  const fal480 = clipPrice(rates, 'fal', '480p', 5)
  const fal1080 = clipPrice(rates, 'fal', '1080p', 5)
  const api480 = clipPrice(rates, 'kling-api', '480p', 5)
  const api1080 = clipPrice(rates, 'kling-api', '1080p', 5)
  const falChecked = findRate(rates, 'fal', 'direct', '480p')?.checkedAt
  return [
    fal480 !== null &&
      fal1080 !== null &&
      falChecked &&
      m.kling_cost_faq_a4_fal({
        fal_5s_480: formatUsd(fal480),
        fal_5s_1080: formatUsd(fal1080),
        fal_checked_date: formatDate(falChecked),
      }),
    api480 !== null &&
      api1080 !== null &&
      m.kling_cost_faq_a4_api({
        api_5s_480: formatNumber(api480, 'units'),
        api_5s_1080: formatNumber(api1080, 'units'),
      }),
    m.kling_cost_faq_a4_web(),
  ]
    .filter(Boolean)
    .join(' ')
}

/** 可见问答与 FAQPage 结构化数据同一份 */
export function klingCostFaq(rates: readonly RateRow[] = RATES): { q: string; a: string }[] {
  return [
    { q: m.kling_cost_faq_q1(), a: m.kling_cost_faq_a1() },
    { q: m.kling_cost_faq_q2(), a: m.kling_cost_faq_a2() },
    { q: m.kling_cost_faq_q3(), a: m.kling_cost_faq_a3() },
    { q: m.kling_cost_faq_q4(), a: fiveSecondAnswer(rates) },
    { q: m.kling_cost_faq_q5(), a: m.kling_cost_faq_a5() },
    { q: m.kling_cost_faq_q6(), a: m.kling_cost_faq_a6() },
    { q: m.kling_cost_faq_q7(), a: m.kling_cost_faq_a7() },
    { q: m.kling_cost_faq_q8(), a: m.kling_cost_faq_a8() },
    { q: m.kling_cost_faq_q9(), a: m.kling_cost_faq_a9() },
    { q: m.kling_cost_faq_q10(), a: m.kling_cost_faq_a10() },
  ]
}
