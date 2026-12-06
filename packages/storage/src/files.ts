import { MEME_TERMS_VERSION } from '@memewhirl/config'
import {
  availableFile,
  contentModerationLog,
  type Database,
  type File,
  file,
  memePhotoConsentFor,
  notFound,
  organization,
  scoped,
  userConsent,
} from '@memewhirl/db'
import {
  type EntitlementOptions,
  getEntitlements,
  requireEntitlement,
} from '@memewhirl/entitlements'
import { AppError, newId } from '@memewhirl/shared'
import { log } from '@memewhirl/shared/log'
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm'
import type { ImageReview } from './image-moderation.ts'
import {
  blockedUpload,
  checkModerationCooldown,
  cooldownSettings,
  reviewUpload,
  type UploadReviewOptions,
} from './moderation.ts'
import { type Storage, UPLOAD_URL_TTL_SECONDS } from './storage.ts'
import { isUploadMimeType } from './upload-types.ts'

export { UPLOAD_MIME_TYPES } from './upload-types.ts'

type StorageDatabase = Database | Parameters<Parameters<Database['transaction']>[0]>[0]

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024
const GB = 1024 ** 3
const fileIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

async function activeWorkspace(db: StorageDatabase, workspaceId: string) {
  const [workspace] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(and(eq(organization.id, workspaceId), isNull(organization.deletedAt)))
    .limit(1)
  if (!workspace) throw notFound()
}

export async function getStorageUsage(db: StorageDatabase, workspaceId: string): Promise<number> {
  const [row] = await scoped(db, workspaceId).select(file, {
    fields: { bytes: sql<string>`coalesce(sum(${file.size}), 0)` },
    where: and(eq(file.status, 'ready'), isNull(file.deletedAt)) as SQL,
  })
  return Number(row?.bytes ?? 0)
}

async function checkQuota(
  db: StorageDatabase,
  workspaceId: string,
  bytes: number,
  options: EntitlementOptions,
) {
  const entitlements = await getEntitlements(db, workspaceId, options)
  requireEntitlement(entitlements, {
    limit: 'storageGb',
    value: ((await getStorageUsage(db, workspaceId)) + bytes) / GB,
  })
}

function checkDeclaration(mime: string, size: number) {
  if (!isUploadMimeType(mime))
    throw new AppError('FILE_TYPE_NOT_ALLOWED', 'Upload a JPEG, PNG, or WebP image.')
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES)
    throw new AppError('FILE_TOO_LARGE', 'File must be between 1 byte and 100 MiB')
}

export async function declareUpload(
  db: Database,
  storage: Storage,
  input: {
    workspaceId: string
    userId: string
    mime: string
    size: number
    rightsConfirmed: boolean
    version: string
    filename?: string | undefined
  },
  options: EntitlementOptions & { mediaMockEnabled?: boolean } = {},
) {
  checkDeclaration(input.mime, input.size)
  if (input.rightsConfirmed !== true)
    throw new AppError(
      'RIGHTS_NOT_CONFIRMED',
      'Confirm you have the right to use this picture and, if it shows real people, that everyone shown is 18 or older and agrees to appear in this video.',
    )
  if (input.version !== MEME_TERMS_VERSION)
    throw new AppError('TERMS_NOT_ACCEPTED', 'Please accept the current terms.', { status: 409 })
  const cooldown = await cooldownSettings(db)
  const fileId = newId()
  // 预发仅保留验收标记，不把用户文件名或用户提供的路径写入对象键。
  const mockFailure = options.mediaMockEnabled && input.filename?.includes('mock-fail')
  const r2Key = `ws/${input.workspaceId}/${fileId}${mockFailure ? '/mock-fail' : ''}`
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`ws:${input.workspaceId}`}, 0))`,
    )
    await activeWorkspace(tx, input.workspaceId)
    await checkModerationCooldown(tx, input.userId, cooldown)
    await checkQuota(tx, input.workspaceId, input.size, options)
    await scoped(tx, input.workspaceId).insert(file, {
      id: fileId,
      userId: input.userId,
      purpose: 'upload',
      status: 'pending',
      r2Key,
      mime: input.mime,
      size: input.size,
    })
    await tx
      .insert(userConsent)
      .values({ userId: input.userId, version: MEME_TERMS_VERSION, fileId })
  })
  const signature = await storage.presignUpload(r2Key, input.mime)
  return { fileId, ...signature }
}

async function removeBlockedUpload(db: Database, storage: Storage, row: File) {
  try {
    await storage.delete(row.r2Key)
    await scoped(db, row.workspaceId).delete(
      file,
      and(eq(file.id, row.id), eq(file.status, 'pending'), eq(file.reviewStatus, 'blocked')),
    )
  } catch {
    // 终态已提交，返回拦截决定；再次确认或定期清理会重试剩余删除。
    log.warn('storage.blocked_cleanup_pending', { workspaceId: row.workspaceId, fileId: row.id })
  }
}

export async function completeUpload(
  db: Database,
  storage: Storage,
  input: { workspaceId: string; fileId: string; userId?: string; filename?: string | undefined },
  options: EntitlementOptions & UploadReviewOptions = {},
): Promise<File> {
  await activeWorkspace(db, input.workspaceId)
  const tenant = scoped(db, input.workspaceId)
  const initial = await tenant.findById(file, input.fileId)
  if (input.userId && initial.userId !== input.userId) throw notFound()
  if (initial.reviewStatus === 'blocked') {
    if (initial.status === 'ready') throw notFound()
    const audit = await tenant.findById(contentModerationLog, initial.id)
    if (audit.reason !== 'approved') {
      await removeBlockedUpload(db, storage, initial)
      // 旧版真人拦截无法区分普通成年人和名人；重复确认仍拒绝，并保留原始审计记录。
      throw blockedUpload(audit.reason === 'real_person' ? 'unsure' : audit.reason)
    }
  }
  if (initial.deletedAt) throw notFound()
  const isPhotoUpload = initial.purpose === 'upload' && initial.mime.startsWith('image/')
  if (isPhotoUpload) {
    const consent = await db.query.userConsent.findFirst({
      columns: { acceptedAt: true },
      where: memePhotoConsentFor(initial.userId, initial.id, MEME_TERMS_VERSION),
    })
    if (!consent)
      throw new AppError(
        'TERMS_NOT_ACCEPTED',
        'Upload your picture again so we can check it before making your video.',
        { status: 409 },
      )
  }
  if (initial.status === 'ready') return initial
  const cooldown = await cooldownSettings(db)
  await checkModerationCooldown(db, initial.userId, cooldown)
  const object = await storage.head(initial.r2Key)
  if (!object) throw new AppError('UPLOAD_NOT_FOUND', 'Upload has not completed', { status: 409 })
  const mismatch =
    object.size !== initial.size || object.mime !== initial.mime || object.size > MAX_UPLOAD_BYTES
  let review: ImageReview | undefined
  if (!mismatch && isPhotoUpload)
    review = await reviewUpload(db, storage, initial, input.filename, options)
  const result = await db.transaction(async (tx) => {
    // 确认与清理、删空间和其他确认共用空间锁；仅 ready 文件计入已用配额。
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`ws:${input.workspaceId}`}, 0))`,
    )
    await activeWorkspace(tx, input.workspaceId)
    const row = await scoped(tx, input.workspaceId).findById(file, input.fileId)
    if (row.deletedAt || row.reviewStatus === 'blocked') throw notFound()
    if (row.status === 'ready') return { row }
    // 按账号串行登记，即使同一用户在多个工作区同时确认也只能触发一次冷却。
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`moderation:${row.userId}`}, 0))`,
    )
    const tenant = scoped(tx, row.workspaceId)
    if (review && review !== 'approved') {
      await tenant.insert(contentModerationLog, {
        id: row.id,
        userId: row.userId,
        stage: 'upload',
        reason: review,
        replayCleanupAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000),
        replayObjectKey: row.r2Key,
      })
      await tenant.updateById(file, row.id, { reviewStatus: 'blocked', deletedAt: new Date() })
      return { row, error: blockedUpload(review), blocked: true }
    }
    // 审核期间若触发冷却，仍执行已发现的内容拦截和删除，仅阻止新的放行。
    await checkModerationCooldown(tx, row.userId, cooldown)
    let error: AppError | undefined
    if (mismatch) {
      error = new AppError('UPLOAD_MISMATCH', 'Uploaded size or type differs from declaration')
    } else {
      try {
        await checkQuota(tx, input.workspaceId, object.size, options)
      } catch (cause) {
        if (!(cause instanceof AppError)) throw cause
        error = cause
      }
    }
    if (error) {
      // 保留 pending 墓碑到签名过期后清理，R2 删除失败也仍有重试线索。
      await scoped(tx, input.workspaceId).updateById(file, row.id, { deletedAt: new Date() })
      return { row, error }
    }
    if (review === 'approved')
      await tenant.insert(contentModerationLog, {
        id: row.id,
        userId: row.userId,
        stage: 'upload',
        reason: review,
      })
    return {
      row: await tenant.updateById(file, row.id, {
        reviewStatus: review === 'approved' ? review : null,
        status: 'ready',
        size: object.size,
      }),
    }
  })
  if (result.error) {
    if (result.blocked) await removeBlockedUpload(db, storage, result.row)
    else await storage.delete(result.row.r2Key)
    throw result.error
  }
  return result.row
}

export async function getFileDownload(
  db: Database,
  storage: Storage,
  input: { workspaceId: string; fileId: string; download?: boolean },
) {
  return signFileDownload(db, storage, input)
}

function signFileDownload(
  db: Database,
  storage: Storage,
  input: { workspaceId: string; fileId: string; download?: boolean; token?: string },
) {
  if (!fileIdPattern.test(input.fileId)) throw notFound()
  // 签名期间持有文件读锁。下架与撤销分享一旦提交，后续请求就无法取得新签名。
  return db.transaction(async (tx) => {
    const [row] = await scoped(tx, input.workspaceId)
      .select(file, {
        fields: { key: file.r2Key },
        where: and(
          eq(file.id, input.fileId),
          availableFile(),
          input.token === undefined ? undefined : eq(file.publicToken, input.token),
        ) as SQL,
      })
      .innerJoin(
        organization,
        and(eq(file.workspaceId, organization.id), isNull(organization.deletedAt)),
      )
      .for('share', { of: file })
    if (!row) throw notFound()
    return storage.presignDownload(row.key, input.download)
  })
}

type ShareInput = { workspaceId: string; userId: string; fileId: string }

async function setFileShare(db: Database, input: ShareInput, token: SQL | null) {
  if (!fileIdPattern.test(input.fileId)) throw notFound()
  await activeWorkspace(db, input.workspaceId)
  const [updated] = await scoped(db, input.workspaceId)
    .update(
      file,
      { publicToken: token },
      and(eq(file.id, input.fileId), eq(file.userId, input.userId), availableFile()),
    )
    .returning({ token: file.publicToken })
  if (!updated) throw notFound()
  return updated.token
}

export async function createFileShare(db: Database, input: ShareInput) {
  return (await setFileShare(
    db,
    input,
    sql`coalesce(${file.publicToken}, ${crypto.randomUUID()})`,
  )) as string
}

export async function revokeFileShare(db: Database, input: ShareInput) {
  await setFileShare(db, input, null)
}

export async function getSharedFileDownload(db: Database, storage: Storage, token: string) {
  // 公开 token 是跨租户定位入口，找到空间后仍通过 scoped 校验文件状态与软删状态。
  const [entry] = await db
    .select({ id: file.id, workspaceId: file.workspaceId })
    .from(file)
    .where(eq(file.publicToken, token))
    .limit(1)
  if (!entry) throw notFound()
  return signFileDownload(db, storage, { workspaceId: entry.workspaceId, fileId: entry.id, token })
}
