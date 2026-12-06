import { MEME_TERMS_VERSION } from './terms.ts'

/**
 * 生成页的图片上传：声明 → 签名 PUT → 确认（确认时服务器核对文件头并审核，design D5）。
 * 与媒体插件的上传流程相同，但要把审核拦截的原因（details.reason）带回页面，按原因说明下一步。
 */
export const MEME_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

const blockReasons = [
  'public_figure',
  'adult',
  'minor',
  'intimate',
  'unsure',
  'unavailable',
] as const
export type UploadBlockReason = (typeof blockReasons)[number]

export class MemeUploadError extends Error {
  constructor(
    readonly code: string,
    readonly reason: UploadBlockReason | null = null,
  ) {
    super(code)
  }
}

// 不用 zod 解析：本模块随生成页进入客户端包，首页包检查不允许 zod 进入共享分包
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const reasons = new Set<string>(blockReasons)

export function uploadBlockReason(error: unknown): UploadBlockReason {
  const reason = record(record(error)?.details)?.reason
  return typeof reason === 'string' && reasons.has(reason)
    ? (reason as UploadBlockReason)
    : 'unsure'
}

function parseDeclaration(body: unknown) {
  const value = record(body)
  const headers = record(value?.headers)
  if (
    typeof value?.fileId !== 'string' ||
    !UUID.test(value.fileId) ||
    typeof value.uploadUrl !== 'string' ||
    !/^https?:\/\//.test(value.uploadUrl) ||
    !headers ||
    !Object.values(headers).every((item) => typeof item === 'string')
  )
    return null
  return {
    fileId: value.fileId,
    uploadUrl: value.uploadUrl,
    headers: headers as Record<string, string>,
  }
}

async function postJson(path: string, input: unknown, fetcher: typeof fetch) {
  const response = await fetcher(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = record(record(body)?.error)
    const code = typeof error?.code === 'string' ? error.code : 'UPLOAD_FAILED'
    throw new MemeUploadError(code, code === 'UPLOAD_BLOCKED' ? uploadBlockReason(error) : null)
  }
  return body
}

export function isMemeUploadType(type: string): boolean {
  return (MEME_UPLOAD_TYPES as readonly string[]).includes(type)
}

/** 成功返回已通过审核的文件 id；被拦截时抛出带原因的 MemeUploadError */
export async function uploadMemePicture(
  workspaceId: string,
  file: File,
  rightsConfirmed: boolean,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  if (!isMemeUploadType(file.type)) throw new MemeUploadError('UNSUPPORTED_TYPE')
  if (!rightsConfirmed) throw new MemeUploadError('RIGHTS_NOT_CONFIRMED')
  const declaration = parseDeclaration(
    await postJson(
      '/api/files/uploads',
      {
        workspaceId,
        mime: file.type,
        size: file.size,
        filename: file.name,
        rightsConfirmed,
        version: MEME_TERMS_VERSION,
      },
      fetcher,
    ),
  )
  if (!declaration) throw new MemeUploadError('UPLOAD_FAILED')
  const put = await fetcher(declaration.uploadUrl, {
    method: 'PUT',
    headers: declaration.headers,
    body: file,
  })
  if (!put.ok) throw new MemeUploadError('UPLOAD_FAILED')
  const result = record(
    await postJson(
      `/api/files/${encodeURIComponent(declaration.fileId)}/complete`,
      { workspaceId, filename: file.name },
      fetcher,
    ),
  )
  if (result?.status !== 'ready' || result.id !== declaration.fileId)
    throw new MemeUploadError('UPLOAD_FAILED')
  return declaration.fileId
}

/** Server Function 抛到客户端的业务错误是 { code, message, details } 对象 */
export function memeErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string')
    return error.code
  return 'UNKNOWN'
}
