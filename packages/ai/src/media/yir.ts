import { AppError } from '@memewhirl/shared'
import { z } from 'zod'
import { type FailureKind, failureKindFromStatus, ProviderFailure } from '../failover/failure.ts'
import {
  type MediaError,
  type MediaProvider,
  type MediaResult,
  type MediaStatus,
  webhookJson,
} from './provider.ts'
import { videoEndpointAudioProblem } from './silent.ts'
import { isSpendLimit } from './spend-limit.ts'

/*
 * yir.ai 标准异步接口（视频）。核对日期 2026-12-30：
 * - 提交：https://yir.ai/docs/reference/videos/submit-video-generation
 * - 状态、查询与取消：https://yir.ai/docs/concepts/task-lifecycle
 * - 错误码：https://yir.ai/docs/production/error-codes
 * - 回调验签：https://yir.ai/docs/production/webhooks
 * - 有声成片照样交付（audio_included）：https://yir.ai/docs/concepts/routing#parameters-that-differ-by-channel
 */
const API_ORIGIN = 'https://gateway.yir.ai'
const SUBMIT_URL = `${API_ORIGIN}/v1/videos/generations`

/**
 * 成片下载主机，只允许精确主机名（不放开整个 r2.cloudflarestorage.com：任何人都能在那里开桶）。
 * 文档未写明，按 2026-12-30 真实回包核对；yir 换存储账号时会变，报错里会带新主机名。
 */
export const YIR_OUTPUT_HOSTS: readonly string[] = [
  '75397736ff6ffddf6c5d8208a05fa738.r2.cloudflarestorage.com',
]

/** 平面参数里名字就是图片角色的字段，各自决定 input.type；一次只用一张图。 */
const IMAGE_ROLES = { reference_image: 'reference', first_frame: 'image' } as const

const WEBHOOK_TOLERANCE_SECONDS = 300
// 官方 SDK 对任务编号的约束（https://yir.ai/docs/integrations/sdk）；是字符串，超出 Number 安全整数。
const jobIdSchema = z.string().regex(/^[1-9]\d{0,31}$/)
const errorSchema = z.object({
  code: z.string(),
  details: z.array(z.object({ reason: z.string().optional() })).nullish(),
})
const errorBodySchema = z.object({ error: errorSchema })
const submitSchema = z.object({ id: jobIdSchema })
const jobSchema = z.object({
  id: jobIdSchema,
  status: z.enum(['queued', 'running', 'delivering', 'succeeded', 'failed', 'cancelled']),
  parameter_notices: z.array(z.record(z.string(), z.unknown())).nullish(),
  result: z
    .object({
      files: z
        .array(
          z.object({
            url: z.url({ protocol: /^https$/ }),
            media_type: z.string(),
            width: z.number().positive().nullish(),
            height: z.number().positive().nullish(),
            duration_ms: z.number().positive().nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
  error: errorSchema.nullish(),
})
type Job = z.infer<typeof jobSchema>

export type YirSubmissionOutcome = 'ambiguous' | 'rejected'

/** httpStatus / submissionOutcome 与 fal、kie 适配器同名，供 media-runner 判断能否重提；不附带上游正文。 */
export class YirProviderError extends ProviderFailure {
  readonly httpStatus: number | undefined
  readonly submissionOutcome: YirSubmissionOutcome | undefined
  readonly causeName: string | undefined

  constructor(
    kind: FailureKind,
    code: string,
    message: string,
    options: {
      httpStatus?: number
      submissionOutcome?: YirSubmissionOutcome
      causeName?: string
    } = {},
  ) {
    super(kind, code, message)
    this.httpStatus = options.httpStatus
    this.submissionOutcome = options.submissionOutcome
    this.causeName = options.causeName
  }
}

/** yir 错误码 → 失败分类；请求错误与失败任务共用，未列出的返回 undefined。 */
const CODE_KINDS: Readonly<Record<string, FailureKind>> = {
  YIR_UNAUTHORIZED: 'auth',
  YIR_INSUFFICIENT_BALANCE: 'auth',
  YIR_SPEND_LIMIT_EXCEEDED: 'auth',
  YIR_RATE_LIMITED: 'rate_limited',
  YIR_BUDGET_EXCEEDED: 'unavailable',
  YIR_NO_EXECUTABLE_ROUTE: 'unavailable',
  YIR_FIDELITY_EXCLUDED: 'unavailable',
  YIR_INVALID_REQUEST: 'rejected_input',
  YIR_INPUT_REJECTED: 'rejected_input',
  YIR_CONTENT_REJECTED: 'content_policy',
}

export function yirRequestFailureKind(
  status: number,
  error?: z.infer<typeof errorSchema>,
): FailureKind {
  // 没有渠道提供该模型时返回 400 + reason: unavailable，请求本身没有问题，可以切换。
  if (error?.details?.some((detail) => detail.reason === 'unavailable')) return 'unavailable'
  const known = error && CODE_KINDS[error.code]
  if (known) return known
  if (status === 402) return 'auth'
  if (status === 422) return 'unavailable'
  return failureKindFromStatus(status)
}

function jobError(job: Job): MediaError {
  if (job.status === 'cancelled')
    return { code: 'YIR_CANCELLED', message: 'yir.ai job was cancelled', kind: 'provider_error' }
  // message / provider_error 可能复述输入，只保留稳定错误码。
  const code = job.error && /^YIR_[A-Z_]{1,60}$/.test(job.error.code) ? job.error.code : undefined
  return {
    code: 'YIR_GENERATION_FAILED',
    message: `yir.ai generation failed${code ? ` (${code})` : ''}`,
    // 执行失败、超时、交付失败与未识别的错误码都是服务商侧原因，可切换。
    kind: (code && CODE_KINDS[code]) || 'provider_error',
  }
}

/** 要求静音但渠道返回了有声视频时，yir 仍算成功，只在 parameter_notices 里标 audio_included。 */
function includesAudio(job: Job): boolean {
  return (job.parameter_notices ?? []).some((notice) =>
    Object.values(notice).includes('audio_included'),
  )
}

function invalidResponse(submission?: YirSubmissionOutcome): never {
  throw new YirProviderError(
    submission === 'ambiguous' ? 'ambiguous' : 'provider_error',
    'YIR_INVALID_RESPONSE',
    'Invalid yir.ai response',
    submission === undefined ? {} : { submissionOutcome: submission },
  )
}

function parse<T>(schema: z.ZodType<T>, value: unknown, submission?: YirSubmissionOutcome): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) invalidResponse(submission)
  return parsed.data
}

function mediaResult(job: Job): MediaResult {
  const files = job.result?.files ?? []
  if (files.length === 0) invalidResponse()
  const outputs = files.map((file) => {
    const { hostname } = new URL(file.url)
    if (!YIR_OUTPUT_HOSTS.includes(hostname))
      // 只报告主机名（不含路径与签名），供按真实回包核对；白名单不自动放宽。
      throw new YirProviderError(
        'provider_error',
        'YIR_INVALID_RESPONSE',
        `yir.ai output host is not allowed (${hostname})`,
      )
    if (!file.media_type.startsWith('video/')) invalidResponse()
    return {
      url: file.url,
      mime: file.media_type,
      ...(file.width ? { width: file.width } : {}),
      ...(file.height ? { height: file.height } : {}),
      ...(file.duration_ms ? { durationSec: file.duration_ms / 1000 } : {}),
    }
  })
  const durations = outputs.map((output) => output.durationSec)
  return {
    outputs,
    ...(durations.every((value) => value !== undefined)
      ? { usage: { seconds: durations.reduce((sum, value) => sum + value, 0) } }
      : {}),
  }
}

function rejectedParams(code: string, message: string): never {
  throw new YirProviderError('rejected_input', code, message, {
    httpStatus: 400,
    submissionOutcome: 'rejected',
  })
}

/** 平面参数 → yir 请求体：图片字段拼成 input.references，max_cost 提到顶层，其余进 parameters。 */
function requestBody(modelId: string, params: Record<string, unknown>) {
  const { prompt, max_cost: maxCost, reference_image, first_frame, ...parameters } = params
  if (typeof prompt !== 'string' || !prompt)
    rejectedParams('YIR_INVALID_PARAMS', 'yir.ai models require a prompt')
  // yir 失败后会自动换到更贵的渠道，没有上限的请求不提交。
  if (!isSpendLimit(maxCost))
    rejectedParams('YIR_SPEND_LIMIT_REQUIRED', 'yir.ai models must declare max_cost in USD')
  const references = Object.entries({ reference_image, first_frame }).filter(
    (entry) => entry[1] !== undefined,
  )
  const [reference, extra] = references
  if (extra || (reference && typeof reference[1] !== 'string'))
    rejectedParams('YIR_INVALID_PARAMS', 'yir.ai models accept one image URL')
  return {
    model: modelId,
    input: reference
      ? {
          type: IMAGE_ROLES[reference[0] as keyof typeof IMAGE_ROLES],
          prompt,
          references: [{ role: reference[0], url: reference[1] }],
        }
      : { type: 'text', prompt },
    parameters,
    max_cost: maxCost,
  }
}

function invalidWebhook(): never {
  throw new AppError('MEDIA_WEBHOOK_INVALID', 'Invalid yir.ai webhook', { status: 400 })
}

function base64Bytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
}

// 与 fal、kie 相同：workerd 不支持 redirect: 'error'，用 manual 并由 !response.ok 拒绝 3xx。
const NO_REDIRECT = 'manual' as const

export interface YirMediaProviderOptions {
  apiKey: string
  /** 控制台 Webhooks 页的签名密钥，与 API 密钥分开。 */
  webhookSecret: string
  /** 每个任务按其 modelId 重建实例。 */
  modelId: string
  fetch: typeof fetch
  now?: () => number
}

export function createYirMediaProvider(options: YirMediaProviderOptions): MediaProvider {
  const now = options.now ?? Date.now
  // 不能以 options 为 this 调用：Workers 的全局 fetch 会抛 Illegal invocation。
  const fetcher = options.fetch
  let hmacKey: Promise<CryptoKey> | undefined

  function notConfigured(): never {
    throw new AppError('AI_PROVIDER_NOT_CONFIGURED', 'yir.ai is not configured', { status: 503 })
  }

  async function request(
    url: string,
    init: { method: 'GET' | 'POST'; submit?: { body: unknown; idempotencyKey: string } },
  ): Promise<unknown> {
    if (!options.apiKey) notConfigured()
    const { submit } = init
    let response: Response
    try {
      response = await fetcher(url, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          ...(submit
            ? { 'Content-Type': 'application/json', 'Idempotency-Key': submit.idempotencyKey }
            : {}),
        },
        ...(submit ? { body: JSON.stringify(submit.body) } : {}),
        redirect: NO_REDIRECT,
        signal: AbortSignal.timeout(30_000),
      })
    } catch (error) {
      throw new YirProviderError(
        submit ? 'ambiguous' : 'provider_error',
        'YIR_TRANSPORT_ERROR',
        'yir.ai request did not complete',
        {
          ...(submit ? { submissionOutcome: 'ambiguous' } : {}),
          causeName: error instanceof Error ? error.name : typeof error,
        },
      )
    }
    const decoded: unknown = await response.json().catch(() => undefined)
    if (response.ok) return decoded
    const { status } = response
    const error = errorBodySchema.safeParse(decoded).data?.error
    // 提交时 5xx / 408、幂等冲突（409）与「任务未找到」（404）都可能已建任务。
    if (
      submit &&
      (status >= 500 ||
        status === 408 ||
        status === 409 ||
        (status === 404 && (!error || error.code === 'YIR_JOB_NOT_FOUND')))
    )
      throw new YirProviderError(
        'ambiguous',
        'YIR_HTTP_ERROR',
        `yir.ai request outcome is unknown (${status})`,
        // 不带 httpStatus：media-runner 把 4xx 当作明确拒绝，会在任务可能已建时直接退分。
        { submissionOutcome: 'ambiguous', causeName: `HTTP ${status}` },
      )
    throw new YirProviderError(
      yirRequestFailureKind(status, error),
      'YIR_HTTP_ERROR',
      `yir.ai request failed (${status})`,
      { httpStatus: status, ...(submit ? { submissionOutcome: 'rejected' } : {}) },
    )
  }

  function jobUrl(jobId: string): string {
    if (!jobIdSchema.safeParse(jobId).success)
      throw new AppError('YIR_INVALID_JOB', 'Invalid yir.ai job ID')
    return `${API_ORIGIN}/v1/jobs/${jobId}`
  }

  function verificationKey(): Promise<CryptoKey> {
    hmacKey ??= crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(options.webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    return hmacKey
  }

  return {
    id: 'yir',
    // 接口支持 Idempotency-Key，但重提时图片地址会重新签名、请求内容不同，yir 返回 409；
    // 因此沿用「不确定即不重提」路径。
    capabilities: { idempotentSubmit: false },
    async submit(input) {
      if (input.modelId !== options.modelId)
        throw new AppError(
          'YIR_INVALID_MODEL',
          'Model does not match this yir.ai provider instance',
        )
      const problem = videoEndpointAudioProblem(
        'yir',
        input.modelId,
        input.params.generate_audio === false,
      )
      if (problem) rejectedParams(problem.code, problem.message)
      const decoded = await request(SUBMIT_URL, {
        method: 'POST',
        submit: {
          body: {
            ...requestBody(options.modelId, input.params),
            ...(input.webhookUrl === undefined ? {} : { webhook_url: input.webhookUrl }),
          },
          idempotencyKey: input.idempotencyKey,
        },
      })
      return { jobId: parse(submitSchema, decoded, 'ambiguous').id }
    },
    async getStatus(jobId): Promise<MediaStatus> {
      const job = parse(jobSchema, await request(jobUrl(jobId), { method: 'GET' }))
      if (job.id !== jobId) invalidResponse()
      if (job.status === 'queued') return { status: 'queued' }
      if (job.status === 'running' || job.status === 'delivering') return { status: 'running' }
      if (job.status !== 'succeeded') return { status: 'failed', error: jobError(job) }
      if (includesAudio(job))
        return {
          status: 'failed',
          error: {
            code: 'YIR_AUDIO_INCLUDED',
            message: 'yir.ai returned a video with audio',
            kind: 'provider_error',
          },
        }
      return { status: 'succeeded', result: mediaResult(job) }
    },
    async cancel(jobId) {
      await request(`${jobUrl(jobId)}/cancel`, { method: 'POST' })
    },
    async parseWebhook(req, rawBody) {
      if (!options.webhookSecret) notConfigured()
      const eventId = req.headers.get('yir-webhook-id')
      const timestamp = req.headers.get('yir-webhook-timestamp')
      const signature = /^v1=([A-Za-z0-9+/]{43}=)$/.exec(
        req.headers.get('yir-webhook-signature') ?? '',
      )?.[1]
      if (
        !eventId ||
        !timestamp ||
        !signature ||
        !/^\d{1,12}$/.test(timestamp) ||
        Math.abs(Math.floor(now() / 1000) - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS ||
        // HMAC-SHA256(时间戳.事件编号.原始正文)，正文用收到的字节原样拼接；subtle.verify 内部为常量时间比较。
        !(await crypto.subtle.verify(
          'HMAC',
          await verificationKey(),
          base64Bytes(signature),
          await new Blob([`${timestamp}.${eventId}.`, rawBody]).arrayBuffer(),
        ))
      )
        invalidWebhook()
      let decoded: unknown
      try {
        decoded = webhookJson(rawBody)
      } catch {
        invalidWebhook()
      }
      const parsed = submitSchema.safeParse(decoded)
      if (!parsed.success) invalidWebhook()
      // 只取任务编号，状态、结果与有声检查统一走主动查询。
      return { jobId: parsed.data.id }
    },
  }
}
