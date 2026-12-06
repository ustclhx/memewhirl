import { createHash } from 'node:crypto'
import {
  aiTask,
  auditLog,
  type Database,
  file,
  notFound,
  scoped,
  studioWork,
  takedownReport,
  user,
} from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import { getRequest } from '@tanstack/react-start/server'
import { and, eq, isNull, like, ne, or, type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getWebRuntime } from '../../server/runtime.ts'
import { findMeme } from '../memes/config.ts'
import type { AdminActionScope, AdminTransaction } from './action.ts'
import { nativeAdminRequest } from './auth-transaction.server.ts'
import {
  canAcceptPictureAppeal,
  requiresRemovalBeforeReview,
  type TakedownDecision,
} from './takedown-policy.ts'

type Reader = Database | AdminTransaction
export interface TakedownEnforcement {
  fileId: string
  userId: string
  sensitive: boolean
  sensitiveEnforced: boolean
  banned: boolean
}

// 工单行锁确保一单只产生一份处置记录。快照在文件清理后仍能按原作者计数。
export const removalForReport = and(
  eq(auditLog.action, 'takedown.remove'),
  eq(auditLog.targetType, 'takedown_report'),
  eq(auditLog.targetId, sql`${takedownReport.id}::text`),
)
// 后续处置必须与首次下架的作品、账号和空间一致，且不能改变有效投诉的计数单位。
const escalationRecorded = sql`exists (
  select 1 from ${auditLog} as escalation
  where escalation.action = 'takedown.escalate'
    and escalation.target_type = ${auditLog.targetType} and escalation.target_id = ${auditLog.targetId}
    and escalation.workspace_id = ${auditLog.workspaceId}
    and escalation.meta->>'fileId' = ${auditLog.meta}->>'fileId'
    and escalation.meta->>'userId' = ${auditLog.meta}->>'userId'
    and escalation.meta @> '{"sensitive":true,"banned":true}'::jsonb
)`
export const enforcementOwner = eq(user.id, sql`(${auditLog.meta}->>'userId')::uuid`)
const permanentBan = sql<boolean>`${user.banned} is true and ${user.banExpires} is null`
// 对客户端只投影操作员需要的字段。撤销凭证的摘要仅供服务端核对。
export const enforcementMeta = sql<TakedownEnforcement | null>`case when ${auditLog.id} is not null then jsonb_build_object(
  'fileId', ${auditLog.meta}->'fileId', 'userId', ${auditLog.meta}->'userId',
  'sensitive', ${auditLog.meta} @> '{"sensitive":true}'::jsonb or ${escalationRecorded},
  'sensitiveEnforced', ${auditLog.meta} @> '{"sensitive":true,"banned":true}'::jsonb or ${escalationRecorded},
  'banned', ${permanentBan}
) end`

async function enforcementFor(db: Reader, id: string, lockOwner = false) {
  const query = db
    .select({
      enforcement: enforcementMeta,
      workspaceId: auditLog.workspaceId,
    })
    .from(takedownReport)
    .innerJoin(auditLog, removalForReport)
    .innerJoin(user, enforcementOwner)
    .where(eq(takedownReport.id, id))
  const [row] = lockOwner ? await query.for('no key update', { of: user }) : await query
  return row?.enforcement ? { ...row, enforcement: row.enforcement } : null
}

async function lockTakedownReport(tx: AdminTransaction, id: string) {
  const [report] = await tx
    .select()
    .from(takedownReport)
    .where(eq(takedownReport.id, id))
    .for('update')
  if (!report) throw notFound()
  return report
}

const reportNotOpen = () =>
  new AppError('REPORT_NOT_OPEN', 'This report is no longer open. Refresh the page.', {
    status: 409,
  })

const unverifiedTarget = () =>
  new AppError(
    'REPORT_TARGET_UNVERIFIED',
    'Couldn’t verify this file and uploader. Look up the link again.',
    { status: 409 },
  )

const uuid = z.uuid()
const outputFiles = z.array(z.object({ id: uuid, mime: z.string() }))

function fileAuditMatch(fileId: string, workspaceId: string) {
  return sql`${auditLog.workspaceId} = ${workspaceId} and ${auditLog.meta}->>'fileId' = ${fileId}`
}

async function studioTakedown() {
  const { default: plugins } = await import('../../plugins.gen.ts')
  return plugins.find(({ id }) => id === 'studio')?.entry.studioTakedown?.()
}

function shareTokenDigest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

interface RecordedOwner {
  fileId: string
  workspaceId: string
  userId: string
}

interface FileAddress {
  condition: SQL | undefined
  auditMatch?: SQL
  taskOwnerId?: string
}

async function readRecordedOwner(
  db: Reader,
  auditMatch: SQL,
): Promise<RecordedOwner | null | undefined> {
  const history = await db
    .selectDistinct({
      fileId: sql<string>`${auditLog.meta}->>'fileId'`,
      userId: sql<string>`${auditLog.meta}->>'userId'`,
      workspaceId: auditLog.workspaceId,
    })
    // biome-ignore lint/plugin: 只有从实际下架审计中唯一匹配的凭证或文件及空间才能证明归属。
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, 'takedown.remove'),
        eq(auditLog.targetType, 'takedown_report'),
        auditMatch,
      ),
    )
    .limit(2)
  const [owner] = history
  if (!owner) return undefined
  if (
    history.length !== 1 ||
    !owner.workspaceId ||
    !uuid.safeParse(owner.fileId).success ||
    !uuid.safeParse(owner.userId).success
  )
    return null
  return { ...owner, workspaceId: owner.workspaceId }
}

async function fileAddress(db: Reader, raw: string | null): Promise<FileAddress | undefined> {
  if (!raw) return
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return
  const appUrl = getWebRuntime().config.APP_URL
  const path = url.pathname.split('/')
  if (url.origin === new URL(appUrl).origin && path[1] === 'api' && path[2] === 'files') {
    const id = path[3]
    if (path.length === 4 && id && uuid.safeParse(id).success) {
      const [space, ...extra] = url.searchParams.getAll('workspaceId')
      if (space && uuid.safeParse(space).success && !extra.length)
        return {
          condition: and(eq(file.id, id), eq(file.workspaceId, space)),
          auditMatch: fileAuditMatch(id, space),
        }
    }
    const token = path[4]
    if (path.length === 5 && id === 'shared' && token && /^[A-Za-z0-9_-]{16,128}$/.test(token))
      return {
        condition: eq(file.publicToken, token),
        auditMatch: sql`${auditLog.meta}->>'shareTokenDigest' = ${shareTokenDigest(token)}`,
      }
    return
  }

  if (url.origin === new URL(appUrl).origin && url.pathname === '/create') {
    const [taskId, ...extraTasks] = url.searchParams.getAll('task')
    const [memeId, ...extraMemes] = url.searchParams.getAll('meme')
    if (
      !taskId ||
      !uuid.safeParse(taskId).success ||
      (memeId !== undefined && !findMeme(memeId)) ||
      extraTasks.length ||
      extraMemes.length
    )
      return
    const [task] = await db
      .select({
        workspaceId: aiTask.workspaceId,
        userId: aiTask.userId,
        files: sql<unknown>`${aiTask.output}->'files'`,
      })
      // biome-ignore lint/plugin: 由已核对来源的生成结果地址定位任务，再按该任务的空间和作者核对文件。
      .from(aiTask)
      // meme 只选择下一次生成的表单；舞台展示 task 指向的已完成梗任务。
      .where(and(eq(aiTask.id, taskId), ne(aiTask.memeId, ''), eq(aiTask.status, 'succeeded')))
    if (!task) return
    // 已清理的输出只用任务实际保存的唯一视频编号与下架审计交叉核对。
    const files = outputFiles.safeParse(task.files)
    const videos = files.success ? files.data.filter((item) => item.mime.startsWith('video/')) : []
    const [video] = videos
    return {
      ...(video &&
        videos.length === 1 && { auditMatch: fileAuditMatch(video.id, task.workspaceId) }),
      taskOwnerId: task.userId,
      condition: and(
        eq(file.workspaceId, task.workspaceId),
        eq(file.sourceTaskId, taskId),
        eq(file.purpose, 'ai_output'),
        like(file.mime, 'video/%'),
      ),
    }
  }

  const studio = await studioTakedown()
  const fileId = await studio?.fileForUrl(db, url)
  return fileId ? { condition: eq(file.id, fileId) } : undefined
}

async function matchFile(
  db: Reader,
  address: FileAddress,
  lock: boolean,
  recorded?: RecordedOwner,
) {
  if (!address.condition) return null
  const live = and(
    address.condition,
    ne(file.purpose, 'avatar'),
    eq(file.status, 'ready'),
    isNull(file.deletedAt),
  )
  // 任务可能含已丢弃的其他输出；只把仍可用的候选与审计所记文件比较。
  const candidates = recorded
    ? or(eq(file.id, recorded.fileId), address.taskOwnerId ? live : address.condition)
    : live
  const query = db
    .select({
      fileId: file.id,
      userId: file.userId,
      workspaceId: file.workspaceId,
      publicToken: file.publicToken,
      deletedAt: file.deletedAt,
      purpose: file.purpose,
      status: file.status,
      matchesTask: address.taskOwnerId ? sql<boolean>`${address.condition}` : sql<boolean>`true`,
      publishedUserId: studioWork.userId,
      publishedWorkspaceId: studioWork.workspaceId,
    })
    // biome-ignore lint/plugin: 仅管理员可通过经核实的本站内容地址跨空间定位，写入使用文件自身所属空间。
    .from(file)
    .leftJoin(studioWork, eq(studioWork.fileId, file.id))
    .where(candidates)
  const rows = lock ? await query.limit(2).for('update', { of: file }) : await query.limit(2)
  // 先判断是否唯一，再核对任务、文件和工作室的作者。过滤掉作者不符的候选会把歧义伪装成唯一匹配。
  const [target] = rows
  if (!target) return recorded ? { ...recorded, publicToken: null, deleted: true } : null
  if (rows.length !== 1 || target.purpose === 'avatar' || target.status !== 'ready') return null
  const { fileId, userId, workspaceId, publishedUserId, publishedWorkspaceId } = target
  if (
    (recorded &&
      (recorded.fileId !== fileId ||
        recorded.userId !== userId ||
        recorded.workspaceId !== workspaceId)) ||
    (address.taskOwnerId && (!target.matchesTask || address.taskOwnerId !== userId)) ||
    (publishedUserId !== null &&
      (publishedUserId !== userId || publishedWorkspaceId !== workspaceId))
  )
    return null
  return {
    fileId,
    userId,
    workspaceId,
    publicToken: target.publicToken,
    deleted: target.deletedAt !== null,
  }
}

async function locateUrl(db: Reader, url: string | null, lock: boolean) {
  const address = await fileAddress(db, url)
  const current = address ? await matchFile(db, address, lock) : null
  if (!address?.auditMatch) return { target: current, recorded: false }
  // 撤销凭证和写入审计在同一事务。先查文件再查审计，才能看见两次查询之间提交的下架。
  const recorded = await readRecordedOwner(db, address.auditMatch)
  if (recorded === undefined) return { target: current, recorded: false }
  if (address.taskOwnerId && recorded?.userId !== address.taskOwnerId)
    return { target: null, recorded: true }
  // 审计有歧义或现存文件与快照冲突时，不可改用别的地址处置。
  return { target: recorded ? await matchFile(db, address, lock, recorded) : null, recorded: true }
}

async function lookupReportFile(
  db: Reader,
  originalUrl: string | null,
  verifiedUrl?: string,
  lock = false,
) {
  const { target } = await locateUrl(db, verifiedUrl ?? originalUrl, lock)
  if (!target || !verifiedUrl || verifiedUrl === originalUrl) return target
  const original = await locateUrl(db, originalUrl, false)
  if (!original.target) return original.recorded ? null : target
  return original.target.fileId === target.fileId &&
    original.target.workspaceId === target.workspaceId &&
    original.target.userId === target.userId
    ? target
    : null
}

export async function inspectTakedownTarget(
  db: Reader,
  adminId: string,
  id: string,
  verifiedUrl?: string,
) {
  const [report] = await db
    .select({ targetUrl: takedownReport.targetUrl })
    .from(takedownReport)
    .where(eq(takedownReport.id, id))
  if (!report) throw notFound()
  const stored = await enforcementFor(db, id)
  if (stored)
    return {
      ...stored.enforcement,
      removed: true,
      protectedAdmin: stored.enforcement.userId === adminId,
    }
  const target = await lookupReportFile(db, report.targetUrl, verifiedUrl)
  if (!target) return null
  const [owner] = await db
    .select({ banned: permanentBan })
    .from(user)
    .where(eq(user.id, target.userId))
  if (!owner) throw notFound()
  return {
    fileId: target.fileId,
    userId: target.userId,
    banned: owner.banned,
    sensitive: false,
    sensitiveEnforced: false,
    removed: false,
    protectedAdmin: target.userId === adminId,
  }
}

async function applyAccountPolicy(
  scope: AdminActionScope,
  reportId: string,
  userId: string,
  sensitive: boolean,
  upheld: boolean,
): Promise<{ banned: boolean; flush?: () => Promise<void> }> {
  const { tx, audit } = scope
  // 先锁作者，再在新的语句快照里计数；同一作者的并发结案只能依次通过。
  const [owner] = await tx
    .select({ banned: permanentBan })
    .from(user)
    .where(eq(user.id, userId))
    .for('no key update')
  if (!owner) throw notFound()
  if (owner.banned) {
    if (!sensitive) return { banned: true }
    const native = await nativeAdminRequest(
      getWebRuntime(),
      tx,
      getRequest().headers,
      '/admin/revoke-user-sessions',
      { userId },
    )
    return { banned: true, flush: native.flush }
  }
  if (!sensitive) {
    if (!upheld) return { banned: false }
    const previous = await tx
      .select({ id: takedownReport.id })
      .from(takedownReport)
      .innerJoin(auditLog, removalForReport)
      .where(
        and(
          eq(takedownReport.status, 'resolved'),
          ne(takedownReport.id, reportId),
          sql`${auditLog.meta}->>'userId' = ${userId}`,
        ),
      )
      .limit(2)
    if (previous.length < 2) return { banned: false }
  }
  const reason = sensitive
    ? upheld
      ? 'Account banned after review of a safety report.'
      : 'Account banned pending review of a safety report.'
    : 'Account banned after three upheld content reports.'
  if (scope.admin.id === userId)
    throw new AppError(
      'SELF_BAN_FORBIDDEN',
      'Another admin must handle this report because it would ban your account.',
      { status: 403 },
    )
  const native = await nativeAdminRequest(
    getWebRuntime(),
    tx,
    getRequest().headers,
    '/admin/ban-user',
    { userId, banReason: reason },
  )
  await audit({
    action: 'user.banned',
    targetType: 'user',
    targetId: userId,
    meta: { reportId, reason },
  })
  return { banned: true, flush: native.flush }
}

export async function removeTakedownTarget(
  scope: AdminActionScope,
  data: {
    id: string
    verifiedUrl?: string | undefined
    expectedFileId: string
    expectedUserId: string
    sensitive?: boolean | undefined
  },
) {
  const { tx, audit } = scope
  const report = await lockTakedownReport(tx, data.id)
  if (report.status === 'rejected') throw reportNotOpen()
  const prior = await enforcementFor(tx, data.id, true)
  const sensitive = report.category === 'adult_or_minor' || data.sensitive === true
  if (prior) {
    const { enforcement, workspaceId } = prior
    if (enforcement.fileId !== data.expectedFileId || enforcement.userId !== data.expectedUserId)
      throw unverifiedTarget()
    if (
      report.status !== 'open' ||
      !sensitive ||
      (enforcement.sensitiveEnforced && enforcement.banned)
    )
      throw new AppError(
        'REPORT_ALREADY_REMOVED',
        'This action has already been completed. Refresh the page.',
        { status: 409 },
      )
    const account = await applyAccountPolicy(scope, data.id, enforcement.userId, true, false)
    const escalated = {
      ...enforcement,
      sensitive: true,
      sensitiveEnforced: true,
      banned: account.banned,
    }
    await audit({
      action: 'takedown.escalate',
      targetType: 'takedown_report',
      targetId: data.id,
      workspaceId,
      meta: escalated,
    })
    return { enforcement: escalated, flush: account.flush, invalidate: undefined }
  }
  // 删除和清理共用空间锁。先从可信地址取得空间，拿锁后重新核实归属和文件是否尚在。
  const expected = await lookupReportFile(tx, report.targetUrl, data.verifiedUrl)
  if (
    !expected ||
    expected.fileId !== data.expectedFileId ||
    expected.userId !== data.expectedUserId
  )
    throw unverifiedTarget()
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`ws:${expected.workspaceId}`},0))`,
  )
  const target = await lookupReportFile(tx, report.targetUrl, data.verifiedUrl, true)
  if (
    !target ||
    target.workspaceId !== expected.workspaceId ||
    target.fileId !== expected.fileId ||
    target.userId !== expected.userId
  )
    throw unverifiedTarget()
  const { fileId, userId, workspaceId } = target
  let invalidate: (() => Promise<void>) | undefined
  if (!target.deleted) {
    const tenant = scoped(tx, workspaceId)
    await tenant.updateById(file, fileId, { reviewStatus: 'blocked', publicToken: null })
    const studio = await studioTakedown()
    invalidate = await studio?.removePublished(
      scope,
      workspaceId,
      fileId,
      sensitive ? 'sexual' : report.category === 'copyright' ? 'copyright' : 'other',
    )
  }
  const account = await applyAccountPolicy(
    scope,
    data.id,
    userId,
    sensitive,
    report.status === 'resolved',
  )
  const enforcement = {
    fileId,
    userId,
    sensitive,
    sensitiveEnforced: sensitive,
    banned: account.banned,
  }
  await audit({
    action: 'takedown.remove',
    targetType: 'takedown_report',
    targetId: data.id,
    workspaceId,
    meta: target.publicToken
      ? { ...enforcement, shareTokenDigest: shareTokenDigest(target.publicToken) }
      : enforcement,
  })
  return { enforcement, invalidate, flush: account.flush }
}

export async function reviewTakedown(
  scope: AdminActionScope,
  data: {
    id: string
    status: TakedownDecision
    resolutionNote: string
    verifiedUrl?: string | undefined
    sensitive?: boolean | undefined
  },
) {
  const report = await lockTakedownReport(scope.tx, data.id)
  if (report.status !== 'open') throw reportNotOpen()
  const prior = await enforcementFor(scope.tx, data.id, true)
  const target = prior?.enforcement
  const acceptedAppeal = data.status === 'appeal_upheld'
  if (acceptedAppeal && !canAcceptPictureAppeal(report.category, data.sensitive, Boolean(target)))
    throw new AppError(
      'REPORT_APPEAL_UNAVAILABLE',
      '“Picture blocked in error” is only available for upload appeals filed under Other. You can’t use it for a report flagged for sexual content, content involving minors or intimate images, or after a takedown has been recorded.',
      { status: 409 },
    )
  const status = data.status === 'appeal_upheld' ? 'rejected' : data.status
  if (data.status === 'resolved' && !target)
    throw new AppError(
      'REPORT_REMOVAL_REQUIRED',
      'Verify and take down the file before marking this report upheld.',
      { status: 409 },
    )
  if (!target && requiresRemovalBeforeReview(report.category, data.sensitive)) {
    const original = await locateUrl(scope.tx, report.targetUrl, false)
    const candidate =
      !original.target &&
      !original.recorded &&
      data.verifiedUrl &&
      data.verifiedUrl !== report.targetUrl
        ? await locateUrl(scope.tx, data.verifiedUrl, false)
        : null
    if (original.target || original.recorded || candidate?.target || candidate?.recorded)
      throw new AppError(
        'REPORT_REMOVAL_REQUIRED',
        'Take down the file before rejecting this report.',
        { status: 409 },
      )
  }
  if (
    target &&
    (report.category === 'adult_or_minor' || data.sensitive || target.sensitive) &&
    !(target.sensitiveEnforced && target.banned)
  )
    throw new AppError(
      'REPORT_SENSITIVE_ENFORCEMENT_REQUIRED',
      'Complete the sensitive-content action and confirm the uploader is banned before closing this report.',
      { status: 409 },
    )
  await scope.tx
    .update(takedownReport)
    .set({
      status,
      resolutionNote: data.resolutionNote,
      resolvedBy: scope.admin.id,
      resolvedAt: new Date(),
    })
    .where(eq(takedownReport.id, data.id))
  const account =
    data.status === 'resolved' && target
      ? await applyAccountPolicy(scope, data.id, target.userId, false, true)
      : null
  await scope.audit({
    action: 'takedown.review',
    targetType: 'takedown_report',
    targetId: data.id,
    meta: acceptedAppeal ? { status, decision: data.status } : { status },
  })
  return { review: { id: data.id, status: data.status }, flush: account?.flush }
}
