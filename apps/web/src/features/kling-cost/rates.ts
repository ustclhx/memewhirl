// Kling 4.5 Preview 费率表（openspec add-kling-cost-page design D1）：示例、对比表与计算器只读这一份。
// 改价步骤：打开 sourceUrl 读到数值 → 改 rate 与 checkedAt → 更新 seo.ts 的 KLING_COST_UPDATED。
// 查不到或没有把握的值写 null（页面显示 Rate unverified），绝不写 0。

/** 金额与积分都用万分之一单位的整数，避免小数累加误差：US$0.0613 = 613，12 积分 = 120000 */
export const SCALE = 10_000

export type PlatformId = 'kling-api' | 'fal' | 'venice' | 'recraft' | 'replicate'
export type RateUnit = 'usd' | 'units' | 'recraft'
export type Resolution = '480p' | '1080p'

export interface Promo {
  /** 限时费率，万分之一单位每秒 */
  rate: number
  /** 截止时刻，ISO 8601 且必须带时区偏移；到这一刻起不再套用 */
  endsAt: string
  /** 向访客显示截止时刻用的时区（IANA 名称），与平台公告一致 */
  timeZone: string
}

export interface RateRow {
  platform: PlatformId
  name: string
  model: 'Kling 4.5 Preview'
  /** direct：直接生成；convert：把同平台的 480p 草稿转成 1080p，草稿另计 */
  mode: 'direct' | 'convert'
  resolution: Resolution
  unit: RateUnit
  /** 每输出秒的标准费率，万分之一单位；未确认为 null */
  rate: number | null
  seconds: { min: number; max: number }
  sourceUrl: string
  /** 最近一次打开来源读到该数值的日期（YYYY-MM-DD）；测试要求不超过 30 天 */
  checkedAt: string
  /** 适用条件的消息键（对比表「Conditions」列） */
  condition:
    | 'kling_cost_row_kling_api'
    | 'kling_cost_row_fal'
    | 'kling_cost_row_venice'
    | 'kling_cost_row_recraft'
    | 'kling_cost_row_replicate'
  promo?: Promo
}

const model = 'Kling 4.5 Preview'
const seconds = { min: 3, max: 45 }

const klingApi = {
  platform: 'kling-api',
  name: 'Kling API',
  model,
  unit: 'units',
  seconds,
  sourceUrl: 'https://kling.ai/document-api/pricing/base/video',
  checkedAt: '2026-12-22',
  condition: 'kling_cost_row_kling_api',
} as const

const fal = {
  platform: 'fal',
  name: 'fal',
  model,
  unit: 'usd',
  seconds,
  sourceUrl: 'https://fal.ai/models/kling/v4.5-preview/text-to-video',
  checkedAt: '2026-12-22',
  condition: 'kling_cost_row_fal',
} as const

const venice = {
  platform: 'venice',
  name: 'Venice',
  model,
  unit: 'usd',
  seconds,
  sourceUrl: 'https://docs.venice.ai/models/kling-4-5-preview',
  checkedAt: '2026-12-22',
  condition: 'kling_cost_row_venice',
} as const

const recraft = {
  platform: 'recraft',
  name: 'Recraft',
  model,
  unit: 'recraft',
  seconds,
  sourceUrl: 'https://www.recraft.ai/blog/kling-4-5-preview',
  checkedAt: '2026-12-22',
  condition: 'kling_cost_row_recraft',
} as const

const replicate = {
  platform: 'replicate',
  name: 'Replicate',
  model,
  unit: 'usd',
  seconds,
  sourceUrl: 'https://replicate.com/kwaivgi/kling-v4.5-preview#pricing',
  checkedAt: '2026-12-22',
  condition: 'kling_cost_row_replicate',
} as const

export const RATES: readonly RateRow[] = [
  { ...klingApi, mode: 'direct', resolution: '480p', rate: 4_200 },
  { ...klingApi, mode: 'direct', resolution: '1080p', rate: 15_700 },
  { ...klingApi, mode: 'convert', resolution: '1080p', rate: 15_700 },
  { ...fal, mode: 'direct', resolution: '480p', rate: 660 },
  { ...fal, mode: 'direct', resolution: '1080p', rate: 2_460 },
  {
    ...fal,
    mode: 'convert',
    resolution: '1080p',
    rate: 2_460,
    sourceUrl: 'https://fal.ai/models/kling/v4.5-preview/draft-to-video',
  },
  { ...venice, mode: 'direct', resolution: '480p', rate: 613 },
  { ...venice, mode: 'direct', resolution: '1080p', rate: 2_463 },
  { ...recraft, mode: 'direct', resolution: '480p', rate: 120_000 },
  { ...recraft, mode: 'direct', resolution: '1080p', rate: 440_000 },
  { ...replicate, mode: 'direct', resolution: '480p', rate: 490 },
  { ...replicate, mode: 'direct', resolution: '1080p', rate: 1_970 },
]

/** Kling 网页账户没有公开的通用扣分数：只给来源与核对日，数值由访客手填 */
export const KLING_WEB = {
  sourceUrl: 'https://kling.ai/feature/kling-4-5-preview',
  checkedAt: '2026-12-22',
} as const

export function findRate(
  rates: readonly RateRow[],
  platform: PlatformId,
  mode: RateRow['mode'],
  resolution: Resolution,
): RateRow | undefined {
  return rates.find(
    (row) => row.platform === platform && row.mode === mode && row.resolution === resolution,
  )
}

/** 整页「核对于」取最早的一个核对日，不夸大新鲜度 */
export function oldestCheckedAt(rates: readonly RateRow[]): string {
  return rates.reduce<string>(
    (oldest, row) => (row.checkedAt < oldest ? row.checkedAt : oldest),
    KLING_WEB.checkedAt,
  )
}
