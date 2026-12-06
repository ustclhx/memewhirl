import {
  completeUpload,
  createFileShare,
  declareUpload,
  getStorageUsage,
  revokeFileShare,
} from '@memewhirl/storage'
import { createServerFn } from '@tanstack/react-start'
import { getWebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'
import { assertMemeGenerationOpen } from '../memes/generation.server.ts'
import {
  completeUploadInput,
  fileInput,
  fileWorkspaceInput,
  requireFileWrite,
  uploadInput,
} from './access.ts'
import { withFileWorkspace } from './middleware.ts'
import { fileReviewOptions } from './runtime.ts'

export const declareFileUpload = createServerFn({ method: 'POST' })
  .middleware([withFileWorkspace])
  .inputValidator(uploadInput)
  .handler(({ context, data }) => {
    // 与 HTTP 上传接口相同：上传只服务于梗生成，真实生成关闭时拒收
    assertMemeGenerationOpen()
    requireFileWrite(context)
    return declareUpload(
      context.db,
      context.storage,
      { ...data, workspaceId: context.workspace.id, userId: context.user.id },
      {
        pastDueGraceDays: templateConfig.billing.pastDueGraceDays,
        mediaMockEnabled: context.mediaMockEnabled,
      },
    )
  })

export const completeFileUpload = createServerFn({ method: 'POST' })
  .middleware([withFileWorkspace])
  .inputValidator(completeUploadInput)
  .handler(({ context, data }) => {
    // 确认上传会调用图片审核，真实生成关闭时拒收
    assertMemeGenerationOpen()
    requireFileWrite(context)
    return completeUpload(
      context.db,
      context.storage,
      {
        workspaceId: context.workspace.id,
        userId: context.user.id,
        fileId: data.fileId,
        filename: data.filename,
      },
      {
        ...fileReviewOptions(getWebRuntime()),
        pastDueGraceDays: templateConfig.billing.pastDueGraceDays,
      },
    )
  })

export const getFileStorageUsage = createServerFn({ method: 'GET' })
  .middleware([withFileWorkspace])
  .inputValidator(fileWorkspaceInput)
  .handler(({ context }) => getStorageUsage(context.db, context.workspace.id))

export const createFileShareToken = createServerFn({ method: 'POST' })
  .middleware([withFileWorkspace])
  .inputValidator(fileInput)
  .handler(async ({ context, data }) => {
    requireFileWrite(context)
    const token = await createFileShare(context.db, {
      workspaceId: context.workspace.id,
      userId: context.user.id,
      fileId: data.fileId,
    })
    return { token, path: `/api/files/shared/${encodeURIComponent(token)}` }
  })

export const revokeFileShareToken = createServerFn({ method: 'POST' })
  .middleware([withFileWorkspace])
  .inputValidator(fileInput)
  .handler(async ({ context, data }) => {
    requireFileWrite(context)
    await revokeFileShare(context.db, {
      workspaceId: context.workspace.id,
      userId: context.user.id,
      fileId: data.fileId,
    })
    return { revoked: true }
  })
