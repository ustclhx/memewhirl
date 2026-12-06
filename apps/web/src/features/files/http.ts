import type { AuthContextSource } from '@memewhirl/auth'
import { isMediaMockEnabled } from '@memewhirl/config'
import type { Database } from '@memewhirl/db'
import type { Capability } from '@memewhirl/platform'
import { AppError, toErrorResponse } from '@memewhirl/shared'
import { log } from '@memewhirl/shared/log'
import {
  completeUpload,
  declareUpload,
  getFileDownload,
  getSharedFileDownload,
  type Storage,
} from '@memewhirl/storage'
import type { WebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'
import { assertMemeGenerationOpen } from '../memes/generation.server.ts'
import {
  completeUploadInput,
  fileInput,
  fileNotFound,
  requireFileWorkspace,
  requireFileWrite,
  uploadInput,
} from './access.ts'
import { fileReviewOptions, requireFileStorage } from './runtime.ts'

export interface FileHttpDeps {
  readonly config?: Pick<
    WebRuntime['config'],
    'MEDIA_MOCK' | 'MODERATION_PROMPT' | 'MODERATION_CONFIG'
  >
  readonly db: Database
  readonly auth: AuthContextSource
  readonly files?: Capability<Storage>
  readonly ai?: WebRuntime['ai']
}

async function fileResponse(action: () => Promise<Response>): Promise<Response> {
  try {
    const response = await action()
    response.headers.set('cache-control', 'no-store')
    return response
  } catch (error) {
    // 真实生成关闭时的拒收是预期结果，不记为存储故障
    if (!(error instanceof AppError) || (error.status >= 500 && error.code !== 'GENERATION_CLOSED'))
      log.error('storage.request.failed', { error })
    const { status, body } = toErrorResponse(error)
    return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
  }
}

const invalidRequest = () => new AppError('INVALID_REQUEST', 'Invalid file request')
const redirectDownload = (url: string) =>
  new Response(null, { status: 302, headers: { location: url } })

export function handleFileUpload(request: Request, deps: FileHttpDeps): Promise<Response> {
  return fileResponse(async () => {
    // 上传只服务于梗生成；真实生成关闭时先于鉴权、建文件记录与签名拒收
    assertMemeGenerationOpen()
    const storage = requireFileStorage(deps)
    const parsed = uploadInput.safeParse(await request.json().catch(() => undefined))
    if (!parsed.success) throw invalidRequest()
    const input = parsed.data
    const context = await requireFileWorkspace({ ...deps, headers: request.headers, ...input })
    requireFileWrite(context)
    const result = await declareUpload(
      deps.db,
      storage,
      { ...input, userId: context.user.id },
      {
        pastDueGraceDays: templateConfig.billing.pastDueGraceDays,
        mediaMockEnabled: isMediaMockEnabled(deps.config ?? {}),
      },
    )
    return Response.json(result)
  })
}

export function handleFileComplete(
  request: Request,
  fileId: string,
  deps: FileHttpDeps,
): Promise<Response> {
  return fileResponse(async () => {
    // 确认上传会调用图片审核（Workers AI 计费）；真实生成关闭时先于鉴权与审核拒收
    assertMemeGenerationOpen()
    const storage = requireFileStorage(deps)
    const body = await request.json().catch(() => undefined)
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalidRequest()
    const parsed = completeUploadInput.safeParse({ ...body, fileId })
    if (!parsed.success) throw invalidRequest()
    const input = parsed.data
    const context = await requireFileWorkspace({ ...deps, headers: request.headers, ...input })
    requireFileWrite(context)
    return Response.json(
      await completeUpload(
        deps.db,
        storage,
        { ...input, userId: context.user.id },
        {
          ...fileReviewOptions(deps),
          pastDueGraceDays: templateConfig.billing.pastDueGraceDays,
        },
      ),
    )
  })
}

export function handleFileDownload(
  request: Request,
  fileId: string,
  deps: FileHttpDeps,
): Promise<Response> {
  return fileResponse(async () => {
    const storage = requireFileStorage(deps)
    const parsed = fileInput.safeParse({
      fileId,
      workspaceId: new URL(request.url).searchParams.get('workspaceId'),
    })
    if (!parsed.success) throw fileNotFound()
    const input = parsed.data
    await requireFileWorkspace({ ...deps, headers: request.headers, ...input })
    return redirectDownload(
      await getFileDownload(deps.db, storage, {
        ...input,
        ...(new URL(request.url).searchParams.get('download') === '1' ? { download: true } : {}),
      }),
    )
  })
}

export function handleSharedFileDownload(
  token: string,
  deps: Pick<FileHttpDeps, 'db' | 'files'>,
): Promise<Response> {
  return fileResponse(async () => {
    const storage = requireFileStorage(deps)
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) throw fileNotFound()
    return redirectDownload(await getSharedFileDownload(deps.db, storage, token))
  })
}
