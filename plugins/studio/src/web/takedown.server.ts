import { type Database, scoped, studioWork } from '@memewhirl/db'
import type { AdminActionScope, AdminTransaction } from '@web/features/admin/action.ts'
import { and, eq, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { studioPublicSite } from './gallery/site.server.ts'
import { applyStudioModeration } from './moderation.server.ts'
import { invalidateStudioMedia } from './work-invalidation.ts'

const uuid = z.uuid()

export async function fileForUrl(db: Database | AdminTransaction, url: URL) {
  // resolveStudioSite 的单站模式会回落到 default；先独立校验绝对来源。
  const site = studioPublicSite(url)
  if (site?.origin !== url.origin) return
  const path = url.pathname.split('/')
  let link: SQL | undefined
  if (path.length === 3 && path[1] === 'gallery' && path[2]) link = eq(studioWork.slug, path[2])
  if (
    path.length === 5 &&
    path[1] === 'media' &&
    path[2] === 'w' &&
    path[3] &&
    uuid.safeParse(path[3]).success &&
    /^[1-9]\d*$/.test(path[4] ?? '')
  ) {
    link = eq(studioWork.id, path[3])
  }
  if (!link) return
  const [work] = await db
    .select({ fileId: studioWork.fileId })
    // biome-ignore lint/plugin: 经站点、作品地址核对管理员工单目标。
    .from(studioWork)
    .where(and(eq(studioWork.site, site.key), link))
  return work?.fileId
}

export async function removePublished(
  scope: AdminActionScope,
  workspaceId: string,
  fileId: string,
  reason: string,
) {
  const tenant = scoped(scope.tx, workspaceId)
  const [work] = await tenant
    .select(studioWork, { where: eq(studioWork.fileId, fileId) })
    .for('update')
  const moderation =
    work?.visibility === 'public' && work.moderation !== 'removed'
      ? await applyStudioModeration(scope, {
          workId: work.id,
          action: 'remove',
          reason,
        })
      : null

  const address = moderation?.invalidate
  if (address)
    return async () => {
      await invalidateStudioMedia(address)
    }
}
