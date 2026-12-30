import { AppError } from '@memewhirl/shared'

/**
 * yir.ai 失败后会自动换到更贵的渠道，登记时必须用只有一个取值的 max_cost 字段写明单条上限（美元）；
 * 固定取值也让用户无法改动。适配器提交时把它提到请求顶层。
 * https://yir.ai/docs/concepts/billing#set-a-spending-limit（2026-12-30 核对）
 */
export function assertSpendLimit(model: {
  provider: string
  paramsSchema?: Record<string, unknown> | null | undefined
}) {
  if (model.provider.trim().toLowerCase() !== 'yir') return
  const properties = model.paramsSchema?.properties as Record<string, unknown> | undefined
  const field = properties?.max_cost as Record<string, unknown> | undefined
  const [value, ...others] = Array.isArray(field?.enum) ? field.enum : []
  if (
    field?.type !== 'string' ||
    others.length > 0 ||
    field.default !== value ||
    !isSpendLimit(value)
  )
    throw new AppError(
      'MEDIA_SPEND_LIMIT_REQUIRED',
      'yir.ai models need a max_cost string field with one enum value in USD and the same default, such as enum ["0.35"] and default "0.35".',
    )
}

/** 正数美元金额字符串，最多六位小数 */
export function isSpendLimit(value: unknown): value is string {
  return typeof value === 'string' && /^(?=.*[1-9])\d{1,4}(\.\d{1,6})?$/.test(value)
}
