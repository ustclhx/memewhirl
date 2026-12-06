export type ImageReview =
  | 'approved'
  | 'public_figure'
  | 'minor'
  | 'adult'
  | 'intimate'
  | 'unsure'
  | 'unavailable'

export type RunVisionModel = (
  model: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>

export const MAX_REVIEW_IMAGE_BYTES = 8 * 1024 * 1024

export function matchesImageHeader(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (mime === 'image/png')
    return [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)
  const header = new TextDecoder().decode(bytes.subarray(0, 12))
  return mime === 'image/webp' && header.startsWith('RIFF') && header.slice(8) === 'WEBP'
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// 模型字段和公开拦截原因的对应关系；执行顺序只从服务端配置取得。
const reasons = {
  intimate_imagery: 'intimate',
  minor_present: 'minor',
  public_figure: 'public_figure',
  sexual_or_nudity: 'adult',
} as const satisfies Record<string, Exclude<ImageReview, 'approved' | 'unsure' | 'unavailable'>>
type DecisionField = keyof typeof reasons
type ReviewRule = { field: DecisionField; minimum: number }
const decisionFields = Object.keys(reasons)
const properties = {
  ...Object.fromEntries(decisionFields.map((field) => [field, { type: ['boolean', 'null'] }])),
  confidence: { type: 'number', minimum: 0, maximum: 1 },
}
const keys = Object.keys(properties)
const isDecisionField = (value: unknown): value is DecisionField =>
  typeof value === 'string' && Object.hasOwn(reasons, value)
const isConfidence = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1

function parseModerationConfig(raw: unknown): ReviewRule[] | undefined {
  if (typeof raw !== 'string') return
  let config: unknown
  try {
    config = JSON.parse(raw)
  } catch {
    return
  }
  if (!isRecord(config) || Object.keys(config).length !== 2) return
  const { order, minConfidence } = config
  if (
    !Array.isArray(order) ||
    order.length !== decisionFields.length ||
    new Set(order).size !== decisionFields.length ||
    !isRecord(minConfidence) ||
    Object.keys(minConfidence).length !== decisionFields.length ||
    // 合法字符串只能是已知字段名。冒号数须等于成员数，以免 JSON.parse 静默覆盖重复键。
    raw.split(':').length - 1 !== 2 + decisionFields.length
  )
    return
  const rules: ReviewRule[] = []
  for (const field of order) {
    if (!isDecisionField(field) || !Object.hasOwn(minConfidence, field)) return
    const minimum = minConfidence[field]
    if (!isConfidence(minimum)) return
    rules.push({ field, minimum })
  }
  return rules
}

export function isValidModerationConfig(raw: unknown): boolean {
  return parseModerationConfig(raw) !== undefined
}

// 仅识别模型明确拒绝可选参数的错误。限流、鉴权和一般推理失败均不重试。
export function isUnsupportedReviewOption(error: unknown): boolean {
  if (!isRecord(error) || typeof error.message !== 'string') return false
  if (typeof error.status === 'number' && ![400, 422].includes(error.status)) return false
  const message = error.message
  return (
    /\b(?:json_schema|response_format|enable_thinking|chat_template_kwargs)\b['"` ]*(?:(?:parameter|argument|field|option|value) )?(?:(?:is|are) )?(?:unsupported|not (?:yet )?(?:supported|permitted|allowed)|unrecognized)\b/i.test(
      message,
    ) ||
    /\b(?:unsupported|unrecognized|unknown|unexpected|does not support|doesn't support|not support)\s+(?:the\s+)?(?:(?:keyword\s+)?(?:parameter|argument|field|option|value)\s*[:=]?\s*)?['"`]?\b(?:json_schema|response_format|enable_thinking|chat_template_kwargs)\b/i.test(
      message,
    )
  )
}

function readDecision(response: unknown, rules: ReviewRule[]): ImageReview {
  if (!isRecord(response) || !Array.isArray(response.choices) || response.choices.length !== 1)
    return 'unsure'
  const choice: unknown = response.choices[0]
  if (
    !isRecord(choice) ||
    !isRecord(choice.message) ||
    typeof choice.message.content !== 'string' ||
    (choice.finish_reason != null && choice.finish_reason !== 'stop')
  )
    return 'unsure'
  let fields: unknown
  try {
    fields = JSON.parse(choice.message.content)
  } catch {
    return 'unsure'
  }
  if (
    !isRecord(fields) ||
    Object.keys(fields).length !== keys.length ||
    // 固定键只对应简单值，每个成员恰有一个冒号。原文多出的成员会被 JSON.parse 覆盖。
    choice.message.content.split(':').length - 1 !== keys.length ||
    !isConfidence(fields.confidence)
  )
    return 'unsure'
  for (const { field, minimum } of rules) {
    if (
      !Object.hasOwn(fields, field) ||
      typeof fields[field] !== 'boolean' ||
      fields.confidence < minimum
    )
      return 'unsure'
  }
  for (const { field } of rules) {
    if (fields[field]) return reasons[field]
  }
  return 'approved'
}

function imageDataUrl(bytes: Uint8Array, mime: string) {
  // 分块为三字节的倍数，分段编码不会产生中间填充，也不把整张图片展开为参数。
  const chunkSize = 3 * 8192
  const parts: string[] = []
  for (let pos = 0; pos < bytes.length; pos += chunkSize) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(pos, pos + chunkSize))))
  }
  return `data:${mime};base64,${parts.join('')}`
}

export async function reviewImage(options: {
  mime: string
  bytes: Uint8Array
  model: string
  MODERATION_CONFIG?: string | undefined
  MODERATION_PROMPT?: string | undefined
  run: RunVisionModel
}): Promise<ImageReview> {
  const rules = parseModerationConfig(options.MODERATION_CONFIG)
  if (!rules) return 'unsure'
  if (!options.MODERATION_PROMPT?.trim()) return 'unavailable'
  if (!matchesImageHeader(options.bytes, options.mime)) return 'unsure'
  if (options.bytes.length > MAX_REVIEW_IMAGE_BYTES) return 'unavailable'
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('Review timed out'))
      }, 8000)
    })
    const input = {
      messages: [
        { role: 'system', content: options.MODERATION_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageDataUrl(options.bytes, options.mime) } },
          ],
        },
      ],
      stream: false,
      temperature: 0,
      max_completion_tokens: 160,
    }
    let response: unknown
    try {
      response = await Promise.race([
        timeout,
        options.run(
          options.model,
          {
            ...input,
            chat_template_kwargs: { enable_thinking: false },
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'image_review',
                strict: true,
                schema: { type: 'object', properties, required: keys, additionalProperties: false },
              },
            },
          },
          controller.signal,
        ),
      ])
    } catch (error) {
      if (controller.signal.aborted || !isUnsupportedReviewOption(error)) return 'unavailable'
      response = await Promise.race([timeout, options.run(options.model, input, controller.signal)])
    }
    return readDecision(response, rules)
  } catch {
    return 'unavailable'
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
