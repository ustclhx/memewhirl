import { countMemeTasksAhead, memeTaskStatus } from '@memewhirl/ai'
import { parseMediaSchema, standardFieldOf } from '@memewhirl/ai/client'
import {
  aiTask,
  availableFile,
  creditHold,
  type Database,
  type File,
  file,
  memePhotoConsentFor,
  notFound,
  scoped,
  userConsent,
} from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import { isUploadMimeType, UPLOAD_MIME_TYPES } from '@memewhirl/storage/upload-types'
import { and, eq, inArray, like, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { getWebRuntime } from '../../server/runtime.ts'
import { type ResolvedWorkspace, resolveDefaultWorkspace } from '../../server/workspace-context.ts'
import { findMeme } from './config.ts'
import { assertMemeGenerationOpen } from './generation.server.ts'
import { readMemePrompt } from './prompt.server.ts'
import { memeServerConfig } from './server-config.server.ts'
import { MEME_SELF_PHOTO_VERSION, MEME_TERMS_VERSION } from './terms.ts'
import type { MemeServer } from './types.ts'

export const submitMemeInput = z.strictObject({
  memeId: z.string().min(1),
  fileId: z.uuid(),
  rightsConfirmed: z.boolean().optional(),
  selfConfirmed: z.boolean().optional(),
})

type ResolvedMeme = MemeServer & { readonly id: string; readonly prompt: string }

export type SubmitMemeMedia = (
  meme: ResolvedMeme,
  fileId: string,
  workspace: ResolvedWorkspace,
) => Promise<{ taskId: string; lane: 'free' | 'paid' }>

export const memeConsentInput = z.strictObject({
  fileId: z.uuid(),
  version: z.string().min(1).max(64),
  rightsConfirmed: z.literal(true),
  /** 真人照只收本人的梗：确认是本人照，或原创卡通、手绘，另记一条同意 */
  selfConfirmed: z.literal(true).optional(),
})

export async function readMemeConsent(
  db: Database,
  userId: string,
  { version, fileId, selfConfirmed }: z.infer<typeof memeConsentInput>,
) {
  if (version !== MEME_TERMS_VERSION)
    throw new AppError('TERMS_NOT_ACCEPTED', 'Please accept the current terms.', { status: 409 })
  const personal = await resolveDefaultWorkspace(db, { id: userId }, null)
  if (!personal) throw notFound()
  const upload = await scoped(db, personal.workspace.id).findById(file, fileId)
  if (
    upload.userId !== userId ||
    upload.purpose !== 'upload' ||
    upload.status !== 'ready' ||
    upload.deletedAt ||
    upload.reviewStatus === 'blocked' ||
    !isUploadMimeType(upload.mime)
  )
    throw notFound()
  // 首次确认只能与上传声明一起写入，旧签名对应的文件不能事后补签。
  const row = await db.query.userConsent.findFirst({
    columns: { acceptedAt: true },
    where: memePhotoConsentFor(userId, fileId, MEME_TERMS_VERSION),
  })
  if (!row)
    throw new AppError(
      'UPLOAD_NOT_REVIEWED',
      'Upload your picture again so we can check it before making your video.',
      { status: 409 },
    )
  if (selfConfirmed)
    await db
      .insert(userConsent)
      .values({ userId, fileId, version: MEME_SELF_PHOTO_VERSION })
      .onConflictDoNothing()
  return { acceptedAt: row.acceptedAt.toISOString() }
}

export function prepareMemeParams(
  meme: ResolvedMeme,
  fileId: string,
  model: { kind: string; paramsSchema: Record<string, unknown> | null },
) {
  const image =
    model.kind === 'video' && standardFieldOf(parseMediaSchema(model.paramsSchema), 'image')
  if (!image)
    throw new AppError('MODEL_UNAVAILABLE', 'The meme video model must support an image input.', {
      status: 503,
    })
  return { ...meme.fixedParams, prompt: meme.prompt, [image]: fileId }
}

export function validateMemeUpload(
  upload: Pick<File, 'reviewStatus' | 'purpose' | 'mime' | 'userId'>,
  userId: string,
) {
  if (upload.userId !== userId) throw notFound()
  if (upload.reviewStatus === 'blocked')
    throw new AppError(
      'UPLOAD_BLOCKED',
      'This image did not pass review. We also block images when the review is inconclusive. Choose another image, or contact support if you think this was a mistake.',
      {
        status: 422,
        publicDetails: { reason: 'unsure' },
      },
    )
  if (
    upload.purpose !== 'upload' ||
    !isUploadMimeType(upload.mime) ||
    upload.reviewStatus !== 'approved'
  )
    throw new AppError('UPLOAD_NOT_REVIEWED', 'Choose an uploaded image that has passed review.', {
      status: 409,
    })
}

export async function submitMemeGeneration(
  db: Database,
  userId: string,
  input: z.infer<typeof submitMemeInput>,
  submit: SubmitMemeMedia,
) {
  // 真实生成关闭时最先拒收：不读提示词与授权、不查免费次数、不预扣积分、不建任务
  assertMemeGenerationOpen()
  if (!input.rightsConfirmed)
    throw new AppError(
      'RIGHTS_NOT_CONFIRMED',
      'Confirm you have the right to use this picture and, if it shows real people, that everyone shown is 18 or older and agrees to appear in this video.',
    )
  const meme = Object.hasOwn(memeServerConfig, input.memeId) && memeServerConfig[input.memeId]
  if (!meme) throw new AppError('MEME_UNKNOWN', 'Meme not found.', { status: 404 })
  const selfPhoto = findMeme(input.memeId)?.photo === 'self'
  if (selfPhoto && !input.selfConfirmed)
    throw new AppError(
      'RIGHTS_NOT_CONFIRMED',
      'Confirm that this is a photo of you alone and you are 18 or older, or that it is an original cartoon or drawing.',
    )
  const prompt = readMemePrompt(input.memeId, getWebRuntime().config.MEME_PROMPTS)
  // 为别的梗确认过的图片没有本梗的专用确认，复用时同样拒收
  const versions = selfPhoto ? [MEME_TERMS_VERSION, MEME_SELF_PHOTO_VERSION] : [MEME_TERMS_VERSION]
  const consents = await Promise.all(
    versions.map((version) =>
      db.query.userConsent.findFirst({
        where: memePhotoConsentFor(userId, input.fileId, version),
      }),
    ),
  )
  if (!consents.every(Boolean))
    throw new AppError('TERMS_NOT_ACCEPTED', 'Please accept the current terms.', { status: 409 })
  const personal = await resolveDefaultWorkspace(db, { id: userId }, null)
  if (!personal) throw notFound()
  return submit({ ...meme, id: input.memeId, prompt }, input.fileId, personal)
}

// 梗提交一张图。读取提交时固化的文件字段，旧任务缺少绑定或有多个候选时无图。
const pictureBinding = z.object({
  fileParams: z.tuple([z.string()]),
  params: z.record(z.string(), z.unknown()),
})

function taskPictureId(input: Record<string, unknown>) {
  const binding = pictureBinding.safeParse(input)
  if (!binding.success) return null
  return z.uuid().safeParse(binding.data.params[binding.data.fileParams[0]]).data ?? null
}

export async function readMemeTask(db: Database, userId: string, taskId: string) {
  const personal = await resolveDefaultWorkspace(db, { id: userId }, null)
  if (!personal) throw notFound()
  const tenant = scoped(db, personal.workspace.id)
  const task = await tenant.findById(aiTask, taskId)
  if (!task.memeId || task.userId !== userId) throw notFound()
  const status = memeTaskStatus(task)
  const pictureId = status === 'running' || status === 'queued' ? taskPictureId(task.input) : null
  const [picture] = pictureId
    ? await tenant.select(file, {
        fields: { id: file.id },
        where: and(
          eq(file.id, pictureId),
          eq(file.userId, userId),
          eq(file.purpose, 'upload'),
          availableFile(),
          eq(file.reviewStatus, 'approved'),
          inArray(file.mime, UPLOAD_MIME_TYPES),
        ) as SQL,
      })
    : []
  const [video] =
    status === 'succeeded'
      ? await tenant
          .select(file, {
            fields: { id: file.id },
            where: and(
              eq(file.sourceTaskId, task.id),
              eq(file.purpose, 'ai_output'),
              availableFile(),
              like(file.mime, 'video/%'),
            ) as SQL,
          })
          .orderBy(file.id)
          .limit(1)
      : []
  return {
    status,
    memeId: task.memeId,
    aheadCount: await countMemeTasksAhead(db, task),
    etaSeconds: null,
    picture: picture
      ? { fileId: picture.id, url: `/api/files/${picture.id}?workspaceId=${personal.workspace.id}` }
      : null,
    video: video
      ? {
          fileId: video.id,
          downloadUrl: `/api/files/${video.id}?workspaceId=${personal.workspace.id}`,
        }
      : null,
    error:
      status === 'failed' || status === 'canceled'
        ? {
            code: task.errorCode ?? (status === 'canceled' ? 'MEDIA_CANCELED' : 'MEDIA_FAILED'),
            refunded:
              task.holdId !== null &&
              (await tenant.findById(creditHold, task.holdId)).status === 'released',
          }
        : null,
  }
}
