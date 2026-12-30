import type { FailureKind } from '../failover/failure.ts'

export interface MediaResult {
  outputs: {
    url: string
    mime: string
    width?: number
    height?: number
    durationSec?: number
  }[]
  /** 只报告服务商实际给出的用量；运行时间不能当作视频时长。 */
  usage?: { images?: number; seconds?: number }
}

export interface MediaError {
  code: string
  message: string
  /** 失败分类，决定能否切换到备用模型；缺省按 provider_error 处理。 */
  kind?: FailureKind
}

export type MediaStatus =
  | { status: 'queued' | 'running'; progress?: number }
  | { status: 'succeeded'; result: MediaResult }
  | { status: 'failed'; error: MediaError }

export type MediaWebhook = { jobId: string } & (
  | { result: MediaResult; error?: never }
  | { error: MediaError; result?: never }
  /** 部分服务商回调不含结果，调用方须查询原作业，不能重提。 */
  | { result?: never; error?: never }
)

export interface MediaSubmitInput {
  modelId: string
  params: Record<string, unknown>
  webhookUrl?: string
  /** ai_task.provider_request_key；不支持幂等提交的实现忽略此键。 */
  idempotencyKey: string
}

export interface MediaProvider {
  readonly id: string
  readonly capabilities: { readonly idempotentSubmit: boolean }
  submit(input: MediaSubmitInput): Promise<{ jobId: string; sync?: MediaResult }>
  getStatus(jobId: string): Promise<MediaStatus>
  /**
   * 必须先校验服务商签名，再解析原始请求体；网络故障仍作为可重试错误抛出。
   * rawBody 是收到的原始字节：先解码成文字再编码会丢掉字节顺序标记，签名就对不上。解析用 webhookJson。
   */
  parseWebhook(req: Request, rawBody: Uint8Array<ArrayBuffer>): Promise<MediaWebhook>
  /** 仅表示取消请求已被接受；已运行的作业可能仍完成。 */
  cancel?(jobId: string): Promise<void>
}

/** 回调正文解析成 JSON（TextDecoder 会去掉开头的字节顺序标记）；不是 JSON 时抛出，由各服务商报签名无效。 */
export function webhookJson(rawBody: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(rawBody))
}

export interface MediaBinaryOutput {
  body: ReadableStream<Uint8Array> | Uint8Array
  mime: string
  width?: number
  height?: number
  durationSec?: number
}

export interface MediaBinaryResult {
  outputs: MediaBinaryOutput[]
  usage?: MediaResult['usage']
}

/** 同步字节只能在同一 Workflow step 内转存，不能作为 step 返回值。 */
export interface SyncMediaProvider {
  readonly id: string
  readonly capabilities: { readonly synchronous: true; readonly idempotentSubmit: boolean }
  run(input: MediaSubmitInput): Promise<MediaBinaryResult>
}

export type TaskMediaProvider = MediaProvider | SyncMediaProvider

export function isSyncMediaProvider(provider: TaskMediaProvider): provider is SyncMediaProvider {
  return 'synchronous' in provider.capabilities && provider.capabilities.synchronous === true
}
