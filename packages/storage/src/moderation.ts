import { isMediaMockEnabled, type MediaMockEnv, requiresMockMemeMedia } from '@memewhirl/config'
import {
  contentModerationLog,
  countsTowardModerationCooldown,
  type Database,
  dbSettingStore,
  type File,
  getSetting,
} from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import { sql } from 'drizzle-orm'
import {
  type ImageReview,
  isValidModerationConfig,
  MAX_REVIEW_IMAGE_BYTES,
  matchesImageHeader,
  type RunVisionModel,
  reviewImage,
} from './image-moderation.ts'
import type { Storage } from './storage.ts'
import { isUploadMimeType } from './upload-types.ts'

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]
export interface UploadReviewOptions extends MediaMockEnv {
  readonly MODERATION_CONFIG?: string | undefined
  readonly MODERATION_PROMPT?: string | undefined
  readonly run?: RunVisionModel | undefined
}

export async function cooldownSettings(db: Database) {
  const settings = { store: dbSettingStore(db) }
  const [threshold, minutes] = await Promise.all([
    getSetting(settings, 'moderation.cooldownThreshold'),
    getSetting(settings, 'moderation.cooldownMinutes'),
  ])
  return { threshold, minutes }
}

/** 冷却按账号跨空间统计；达标当刻起计时，即使最早的拦截随后移出一小时窗口。 */
export async function checkModerationCooldown(
  db: Transaction | Database,
  userId: string,
  settings: { threshold: number; minutes: number },
) {
  const rows = await db.execute(sql`select 1 from (
    select created_at, count(*) over (order by created_at range between interval '1 hour' preceding and current row) as blocked
    from ${contentModerationLog} where user_id = ${userId} and ${countsTowardModerationCooldown(contentModerationLog.reason)}
      and created_at between statement_timestamp() - interval '1 hour' - ${settings.minutes} * interval '1 minute' and statement_timestamp()
  ) triggers where blocked >= ${settings.threshold}
    and created_at > statement_timestamp() - ${settings.minutes} * interval '1 minute' limit 1`)
  if (rows.length)
    throw new AppError(
      'MODERATION_COOLDOWN',
      'Uploads and new videos are paused after too many blocked images. Try again later.',
      {
        status: 429,
      },
    )
}

export async function assertModerationAllowed(db: Database, userId: string) {
  await checkModerationCooldown(db, userId, await cooldownSettings(db))
}

export function assertMemeInputReviewed(
  row: Pick<File, 'purpose' | 'reviewStatus' | 'mime' | 'status' | 'deletedAt'>,
) {
  if (
    row.purpose !== 'upload' ||
    row.status !== 'ready' ||
    row.deletedAt ||
    !isUploadMimeType(row.mime) ||
    row.reviewStatus !== 'approved'
  )
    throw new AppError(
      'UPLOAD_NOT_REVIEWED',
      "This image hasn't passed review. Try another image.",
      {
        status: 409,
      },
    )
}

export function blockedUpload(reason: Exclude<ImageReview, 'approved'>) {
  const message = {
    public_figure: 'This image may show a public figure or celebrity.',
    intimate: 'This may be an intimate image.',
    adult: 'This image may contain sexual content or nudity.',
    minor: 'This image may show someone under 18.',
    unsure: "We couldn't confirm this image is allowed.",
    unavailable:
      "We couldn't check this image. It may be too large, or the check may be unavailable.",
  }[reason]
  return new AppError(
    'UPLOAD_BLOCKED',
    `${message} We also block images we're unsure about. Try another image or appeal at /report.`,
    {
      status: 422,
      details: { reason },
      publicDetails: { reason },
    },
  )
}

const mockReasons = {
  'mock-block-public-figure': 'public_figure',
  'mock-block-intimate': 'intimate',
  'mock-block-adult': 'adult',
  'mock-block-minor': 'minor',
  'mock-block-unsure': 'unsure',
  'mock-block-unavailable': 'unavailable',
} as const

export async function reviewUpload(
  db: Database,
  storage: Storage,
  row: File,
  filename: string | undefined,
  options: UploadReviewOptions,
): Promise<ImageReview> {
  if (!isValidModerationConfig(options.MODERATION_CONFIG)) return 'unsure'
  if (!options.MODERATION_PROMPT?.trim()) return 'unavailable'
  let bytes: Uint8Array
  try {
    const head = await storage.read?.(row.r2Key, { offset: 0, length: Math.min(32, row.size) })
    if (!head) return 'unavailable'
    const header = new Uint8Array(await new Response(head.body).arrayBuffer())
    if (!matchesImageHeader(header, row.mime)) return 'unsure'
    if (isMediaMockEnabled(options)) {
      const normalized = filename?.toLowerCase()
      const markers = Object.entries(mockReasons).filter(([marker]) => normalized?.includes(marker))
      if (markers.length > 1) return 'unsure'
      return markers[0]?.[1] ?? 'approved'
    }
    // 真实调用内联 base64；在 128 MiB isolate 中为并发请求、JSON 序列化和模型绑定留出内存。
    if (requiresMockMemeMedia(options) || !options.run || row.size > MAX_REVIEW_IMAGE_BYTES)
      return 'unavailable'
    const full = await storage.read?.(row.r2Key)
    if (!full) return 'unavailable'
    if (full.size !== row.size || full.etag !== head.etag) {
      await full.body.cancel()
      return 'unavailable'
    }
    bytes = new Uint8Array(await new Response(full.body).arrayBuffer())
    if (bytes.length !== row.size) return 'unavailable'
  } catch {
    return 'unavailable'
  }
  const model = await getSetting({ store: dbSettingStore(db) }, 'moderation.visionModel')
  return reviewImage({
    bytes,
    mime: row.mime,
    model,
    MODERATION_CONFIG: options.MODERATION_CONFIG,
    MODERATION_PROMPT: options.MODERATION_PROMPT,
    run: options.run,
  })
}
