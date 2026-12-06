import { createHash, createHmac } from 'node:crypto'
import { createAuth, requireFreshSession } from '@memewhirl/auth'
import { defineTemplateConfig } from '@memewhirl/config'
import {
  adminStepUp,
  aiTask,
  auditLog,
  file,
  scoped,
  session,
  studioWork,
  submitTakedownReport,
  takedownReport,
  takedownReportCommitted,
  user,
} from '@memewhirl/db'
import type { KeyValueStore } from '@memewhirl/platform'
import { newId } from '@memewhirl/shared'
import { cleanupFiles, createFileShare } from '@memewhirl/storage'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { deleteStudioWork } from '../../../plugins/studio/src/web/works-delete.server.ts'
import {
  deleteStudioFixtures,
  seedStudioOutput,
  seedStudioWorkspace,
} from '../../../plugins/studio/test/works-fixtures.ts'
import { listAuditLogs } from '../src/features/admin/audit.ts'
import {
  inspectAdminTakedownTarget,
  listAdminTakedownReports,
  removeAdminTakedownContent,
  reviewAdminTakedownReport,
  viewAdminTakedownContact,
} from '../src/features/admin/takedown-reports.functions.ts'
import { handleSharedFileDownload } from '../src/features/files/http.ts'
import { adminCache, cacheValues, createAdminTestDb } from './admin-test-resources.ts'

// 仅替换 RPC 传输；数据校验、实时管理员守卫和事务审计都走生产逻辑。
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    let parse: (input: unknown) => unknown
    const builder = {
      middleware: () => builder,
      validator: (schema: { parse(input: unknown): unknown }) => {
        parse = (value) => schema.parse(value)
        return builder
      },
      handler:
        (fn: (input: { context: unknown; data: unknown }) => unknown) =>
        async ({ context, data }: { context: unknown; data: unknown }) =>
          fn({ context, data: parse(data) }),
    }
    return builder
  },
}))
vi.mock('../src/features/admin/admin.functions.ts', () => ({ adminMiddleware: {} }))

vi.mock('../src/plugins.gen.ts', async () => {
  const studio = await import('../../../plugins/studio/src/web/takedown.server.ts')
  return { default: [{ id: 'studio', entry: { studioTakedown: () => studio } }] }
})

const db = createAdminTestDb()
const migrator = createAdminTestDb('migrator')
const appUrl = 'http://localhost:3000'
const secret = 'test-secret-0123456789-abcdefghijklmnopqrstuvwxyz'
const authEnv = { APP_URL: appUrl, BETTER_AUTH_SECRET: secret }
const config = defineTemplateConfig({
  app: { name: 'Test', url: appUrl, supportEmail: 'support@example.test' },
  auth: { oauth: [], turnstile: false },
})
const makeAuth = (database: typeof db, cache: KeyValueStore = adminCache) =>
  createAuth(authEnv, database, { cache, config, sendEmail: async () => {} })
const request = vi.hoisted(() => ({ headers: new Headers() }))
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => request }))
vi.mock('../src/server/runtime.ts', () => ({
  getWebRuntime: () => ({ config: authEnv, createAuth: makeAuth, cache: adminCache }),
}))
const adminId = newId()
const adminSessionId = newId()
const context = { db, admin: { id: adminId }, session: { id: adminSessionId, userId: adminId } }
const workspaces: string[] = []
const sessionIds: string[] = []
async function uploader(userId?: string) {
  const owner = await seedStudioWorkspace(db, userId ? { userId } : {})
  workspaces.push(owner.workspaceId)
  const { fileId, taskId } = await seedStudioOutput(db, owner, { kind: 'video' })
  return {
    ...owner,
    fileId,
    taskId,
    url: `${appUrl}/api/files/${fileId}?workspaceId=${owner.workspaceId}`,
  }
}
function sharedDownload(token: string) {
  const storage = {
    head: vi.fn(),
    delete: vi.fn(),
    presignUpload: vi.fn(),
    presignDownload: vi.fn(async () => 'https://example.test/fixture'),
  }
  const download = () =>
    handleSharedFileDownload(token, { db, files: { available: true, value: storage } })
  return { storage, download }
}
async function signedIn(id: string, sessionId = newId()) {
  const token = newId()
  const expiresAt = new Date(Date.now() + 3600000)
  await db.insert(session).values({ id: sessionId, userId: id, token, expiresAt })
  sessionIds.push(sessionId)
  const cookieName = (await makeAuth(db).$context).authCookies.sessionToken.name
  const signature = createHmac('sha256', secret).update(token).digest('base64')
  const headers = new Headers({
    origin: appUrl,
    cookie: `${cookieName}=${encodeURIComponent(`${token}.${signature}`)}`,
  })
  return { token, headers, expiresAt }
}
const review = (
  id: string,
  status: string,
  resolutionNote = 'Private review note',
  extra: Record<string, unknown> = {},
) =>
  (reviewAdminTakedownReport as (input: unknown) => Promise<unknown>)({
    context,
    data: { id, status, resolutionNote, ...extra },
  })
const inspect = (id: string, verifiedUrl?: string) =>
  (inspectAdminTakedownTarget as (input: unknown) => ReturnType<typeof inspectAdminTakedownTarget>)(
    { context, data: { id, verifiedUrl } },
  )
const remove = (
  id: string,
  owner: { fileId: string; userId: string },
  extra: Record<string, unknown> = {},
) =>
  (removeAdminTakedownContent as (input: unknown) => ReturnType<typeof removeAdminTakedownContent>)(
    { context, data: { id, expectedFileId: owner.fileId, expectedUserId: owner.userId, ...extra } },
  )
async function openReport(
  targetUrl: string | null,
  extra: Partial<typeof takedownReport.$inferInsert> = {},
) {
  const id = newId()
  await db.insert(takedownReport).values({ ...report, id, targetUrl, ...extra })
  return id
}
const networkHash = newId()
const report = {
  category: 'likeness' as const,
  targetUrl: 'https://example.test/video',
  contactEmail: 'person@example.test',
  declaration: true,
  networkHash,
}
beforeAll(async () => {
  await db
    .insert(user)
    .values({ id: adminId, role: 'admin', name: 'Reviewer', email: `${adminId}@example.test` })
  request.headers = (await signedIn(adminId, adminSessionId)).headers
  await db.insert(adminStepUp).values({
    sessionId: adminSessionId,
    userId: adminId,
    method: 'password',
    verifiedAt: new Date(),
    expiresAt: new Date(Date.now() + 3600000),
  })
})
afterAll(async () => {
  await migrator.delete(auditLog).where(eq(auditLog.actorUserId, adminId))
  await db.delete(takedownReport).where(eq(takedownReport.networkHash, networkHash))
  await db.delete(session).where(inArray(session.id, sessionIds))
  await deleteStudioFixtures(db, workspaces)
  await db.delete(user).where(eq(user.id, adminId))
  await Promise.all([db.$client.end(), migrator.$client.end()])
})

it('rolls back failed enqueue and admits at most ten concurrent submissions per rolling hour', async () => {
  let failedId = ''
  await expect(
    submitTakedownReport(db, report, async (_tx, id) => {
      failedId = id
      throw new Error('queue unavailable')
    }),
  ).rejects.toThrow('queue unavailable')
  expect(await takedownReportCommitted(db, failedId)).toBe(false)
  const enqueue = vi.fn(async () => {})
  const results = await Promise.allSettled(
    Array.from({ length: 11 }, () => submitTakedownReport(db, report, enqueue)),
  )
  expect(enqueue).toHaveBeenCalledTimes(10)
  const accepted = results.filter((result) => result.status === 'fulfilled')
  const refused = results.filter((result) => result.status === 'rejected')
  expect(accepted).toHaveLength(10)
  expect(refused).toHaveLength(1)
  expect(refused[0]?.reason).toMatchObject({ code: 'RATE_LIMITED', status: 429 })
  const first = accepted[0]?.value
  if (!first) throw new Error('Expected a submitted report')
  expect(await takedownReportCommitted(db, first)).toBe(true)
  await db
    .update(takedownReport)
    .set({ createdAt: sql`now() - interval '61 minutes'` })
    .where(eq(takedownReport.id, first))
  await expect(submitTakedownReport(db, report, enqueue)).resolves.toEqual(expect.any(String))
})

it('records each review decision once and keeps private notes out of the audit log', async () => {
  const owner = await uploader()
  for (const status of ['resolved', 'rejected'] as const) {
    const id = newId()
    await db.insert(takedownReport).values({ ...report, id })
    await expect(review(id, 'open', 'Keep open')).rejects.toThrow()
    await expect(review(id, status, '  ')).rejects.toThrow()
    if (status === 'resolved') {
      await expect(review(id, status)).rejects.toMatchObject({ code: 'REPORT_REMOVAL_REQUIRED' })
      await remove(id, owner, { verifiedUrl: owner.url })
    }
    await expect(review(id, status, 'Private review note')).resolves.toEqual({ id, status })
    await expect(review(id, status, 'A later edit')).rejects.toMatchObject({
      code: 'REPORT_NOT_OPEN',
    })
    const [stored] = await db.select().from(takedownReport).where(eq(takedownReport.id, id))
    expect(stored).toMatchObject({
      status,
      resolutionNote: 'Private review note',
      resolvedBy: adminId,
      resolvedAt: expect.any(Date),
    })
    const audits = await db
      .select({ action: auditLog.action, meta: auditLog.meta })
      .from(auditLog)
      .where(eq(auditLog.targetId, id))
    expect(audits.filter((row) => row.action === 'takedown.review')).toEqual([
      { action: 'takedown.review', meta: { status } },
    ])
  }
})

it('omits contact emails from the queue and audits each explicit disclosure', async () => {
  const id = newId()
  await db.insert(takedownReport).values({ ...report, id, status: 'rejected' })
  const context = { db, admin: { id: adminId } }
  const list = listAdminTakedownReports as (
    input: unknown,
  ) => ReturnType<typeof listAdminTakedownReports>
  const page = await list({ context, data: { status: 'rejected' } })
  expect(page.rows.some((row) => row.id === id)).toBe(true)
  expect(page.rows.every((row) => !('contactEmail' in row))).toBe(true)

  const view = viewAdminTakedownContact as (
    input: unknown,
  ) => ReturnType<typeof viewAdminTakedownContact>
  const data = { id }
  await expect(view({ context: { db, admin: { id: newId() } }, data })).rejects.toMatchObject({
    isNotFound: true,
  })
  // PostgreSQL 的 text 不接受 NUL 字节，使本次审计插入失败而不修改表的权限或约束。
  await expect(view({ context: { ...context, ip: '\0' }, data })).rejects.toThrow()
  await expect(view({ context, data })).resolves.toEqual({ contactEmail: report.contactEmail })
  const audits = await db.select().from(auditLog).where(eq(auditLog.targetId, id))
  expect(audits).toHaveLength(1)
  expect(audits[0]).toMatchObject({
    action: 'takedown.view_contact',
    targetType: 'takedown_report',
    actorUserId: adminId,
    meta: null,
  })
  expect(JSON.stringify(audits)).not.toContain(report.contactEmail)
})

it('verifies site, workspace, uploader and unique finished meme output before removing a referenced work', async () => {
  const owner = await uploader()
  const tenant = scoped(db, owner.workspaceId)
  const slug = newId()
  const token = newId()
  await tenant.updateById(file, owner.fileId, { publicToken: token })
  await tenant.updateById(aiTask, owner.taskId, { memeId: 'dance' })
  const [work] = await tenant
    .insert(studioWork, {
      id: newId(),
      userId: owner.userId,
      fileId: owner.fileId,
      taskId: owner.taskId,
      site: 'default',
      slug,
      title: 'Fixture',
      kind: 'video',
      modelKey: 'fixture',
    })
    .returning()
  if (!work) throw new Error('Missing work')
  const id = await openReport(owner.url.replace(appUrl, 'https://external.example'))
  const resultUrl = `${appUrl}/create?meme=dance&task=${owner.taskId}`
  for (const raw of [
    undefined,
    owner.url.replace(owner.workspaceId, newId()),
    `https://external.example/gallery/${slug}`,
    `${appUrl}/create?meme=dance`,
    resultUrl.replace('dance', 'other'),
    resultUrl.replace(appUrl, 'https://external.example'),
    `${resultUrl}&task=${newId()}`,
    `${resultUrl}&meme=hug`,
    `${appUrl}/create?task=${newId()}`,
  ])
    expect(await inspect(id, raw)).toBeNull()
  for (const raw of [
    owner.url,
    resultUrl,
    `${appUrl}/create?task=${owner.taskId}`,
    resultUrl.replace('dance', 'hug'),
    `${appUrl}/gallery/${slug}`,
    `${appUrl}/media/w/${work.id}/1`,
    `${appUrl}/api/files/shared/${token}`,
  ])
    expect(await inspect(id, raw)).toMatchObject({
      fileId: owner.fileId,
      userId: owner.userId,
      banned: false,
    })
  await tenant.updateById(aiTask, owner.taskId, { memeId: null })
  expect(await inspect(id, resultUrl)).toBeNull()
  await tenant.updateById(aiTask, owner.taskId, { memeId: 'dance', status: 'running' })
  expect(await inspect(id, resultUrl)).toBeNull()
  await tenant.updateById(aiTask, owner.taskId, { status: 'succeeded' })
  const duplicateId = newId()
  await tenant.insert(file, {
    id: duplicateId,
    userId: owner.userId,
    purpose: 'ai_output',
    status: 'ready',
    mime: 'video/mp4',
    sourceTaskId: owner.taskId,
    r2Key: duplicateId,
    size: 1,
  })
  expect(await inspect(id, resultUrl)).toBeNull()
  await tenant.updateById(file, duplicateId, { userId: adminId })
  expect(await inspect(id, resultUrl)).toBeNull()
  await expect(
    remove(id, owner, { verifiedUrl: owner.url, expectedUserId: newId() }),
  ).rejects.toMatchObject({ code: 'REPORT_TARGET_UNVERIFIED' })
  await tenant.updateById(studioWork, work.id, { userId: adminId })
  expect(await inspect(id, owner.url)).toBeNull()
  await tenant.updateById(studioWork, work.id, { userId: owner.userId })
  await tenant.updateById(file, duplicateId, { deletedAt: new Date() })
  const attempts = await Promise.allSettled([
    remove(id, owner, { verifiedUrl: resultUrl.replace('dance', 'hug') }),
    remove(id, owner, { verifiedUrl: `${appUrl}/create?task=${owner.taskId}` }),
  ])
  expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1)
  expect(attempts.filter((a) => a.status === 'rejected')[0]?.reason).toMatchObject({
    code: 'REPORT_ALREADY_REMOVED',
  })
  expect(await tenant.findById(file, owner.fileId)).toMatchObject({
    reviewStatus: 'blocked',
    publicToken: null,
    deletedAt: null,
  })
  expect(await tenant.findById(studioWork, work.id)).toMatchObject({
    moderation: 'removed',
    version: 2,
  })
  expect(await inspect(id)).toMatchObject({ fileId: owner.fileId, userId: owner.userId })
  const related = await openReport(`${appUrl}/api/files/shared/${token}`)
  expect(await inspect(related)).toMatchObject({ fileId: owner.fileId, userId: owner.userId })
})

it('verifies the original uploader for a second report after revoking the public share', async () => {
  const owner = await uploader()
  const decoy = await uploader()
  const token = await createFileShare(db, owner)
  const share = `${appUrl}/api/files/shared/${token}`
  const initial = await openReport(share, { category: 'copyright' })
  const subsequent = await openReport(share, { category: 'adult_or_minor' })
  const { storage, download } = sharedDownload(token)
  expect((await download()).status).toBe(302)
  const result = {
    fileId: owner.fileId,
    userId: owner.userId,
    sensitive: false,
    sensitiveEnforced: false,
    banned: false,
  }
  expect(await remove(initial, owner)).toEqual(result)
  expect((await download()).status).toBe(404)
  const stored = await db.query.auditLog.findFirst({ where: eq(auditLog.targetId, initial) })
  expect(stored?.meta).toEqual({
    ...result,
    shareTokenDigest: createHash('sha256').update(token).digest('hex'),
  })
  const audit = await listAuditLogs(db, {
    offset: 0,
    workspaceId: owner.workspaceId,
    action: 'takedown.remove',
  })
  expect(audit.rows.map((row) => row.log.meta)).toEqual([result])
  const list = listAdminTakedownReports as (
    input: unknown,
  ) => ReturnType<typeof listAdminTakedownReports>
  const queue = await list({ context, data: { status: 'open' } })
  expect(queue.rows.find((row) => row.id === initial)?.enforcement).toEqual(result)
  expect(await inspect(subsequent)).toMatchObject({ fileId: owner.fileId, userId: owner.userId })
  expect(await inspect(subsequent, decoy.url)).toBeNull()
  await expect(remove(subsequent, decoy, { verifiedUrl: decoy.url })).rejects.toMatchObject({
    code: 'REPORT_TARGET_UNVERIFIED',
  })
  expect(await remove(subsequent, owner)).toMatchObject({
    fileId: owner.fileId,
    userId: owner.userId,
    sensitive: true,
    banned: true,
  })
  expect((await download()).status).toBe(404)
  expect(storage.presignDownload).toHaveBeenCalledTimes(1)
})

it.each([
  { stage: 'uploader deletion', purge: false, decision: 'rejected' },
  { stage: 'storage cleanup', purge: true, decision: 'resolved' },
])(
  'retains attribution and requires a new sensitive action after $stage',
  async ({ purge, decision }) => {
    const owner = await uploader()
    const decoy = await uploader()
    const actor = await signedIn(owner.userId)
    const token = await createFileShare(db, owner)
    const share = `${appUrl}/api/files/shared/${token}`
    const { storage, download } = sharedDownload(token)
    const tenant = scoped(db, owner.workspaceId)
    await tenant.updateById(aiTask, owner.taskId, {
      memeId: 'dance',
      output: { files: [{ id: owner.fileId, mime: 'video/mp4' }] },
    })
    const initial = await openReport(share, { category: 'copyright' })
    await remove(initial, owner)
    await review(initial, 'resolved')
    expect((await download()).status).toBe(404)

    await deleteStudioWork(db, storage, {
      workspaceId: owner.workspaceId,
      fileId: owner.fileId,
      actor: { userId: owner.userId, role: 'owner', workspaceReadOnly: false },
    })
    expect(await tenant.findById(file, owner.fileId)).toMatchObject({ deletedAt: expect.any(Date) })
    if (purge) {
      expect(await cleanupFiles(db, storage, { workspaceIds: [owner.workspaceId] })).toMatchObject({
        deleted: 1,
        failed: 0,
      })
      expect(await tenant.select(file, { where: eq(file.id, owner.fileId) })).toHaveLength(0)
    }
    expect((await download()).status).toBe(404)
    const id = await openReport(share, { category: 'adult_or_minor' })
    const identity = { fileId: owner.fileId, userId: owner.userId }
    expect(await inspect(id)).toMatchObject({ ...identity, banned: false })
    expect(await inspect(id, owner.url)).toMatchObject(identity)
    expect(await inspect(id, `${appUrl}/create?task=${owner.taskId}`)).toMatchObject(identity)
    expect(await inspect(id, owner.url.replace(owner.workspaceId, decoy.workspaceId))).toBeNull()
    expect(await inspect(id, decoy.url)).toBeNull()
    for (const changed of [{ expectedFileId: decoy.fileId }, { expectedUserId: decoy.userId }]) {
      await expect(remove(id, owner, changed)).rejects.toMatchObject({
        code: 'REPORT_TARGET_UNVERIFIED',
      })
    }
    for (const status of ['rejected', 'resolved']) {
      await expect(review(id, status)).rejects.toMatchObject({ code: 'REPORT_REMOVAL_REQUIRED' })
    }

    const enforcement = { ...identity, sensitive: true, sensitiveEnforced: true, banned: true }
    expect(await remove(id, owner)).toEqual(enforcement)
    expect(await db.query.user.findFirst({ where: eq(user.id, owner.userId) })).toMatchObject({
      banned: true,
      banExpires: null,
    })
    expect(
      await db.query.session.findFirst({ where: eq(session.token, actor.token) }),
    ).toBeUndefined()
    expect(
      await db.query.auditLog.findMany({ where: eq(auditLog.targetId, owner.userId) }),
    ).toEqual([
      expect.objectContaining({
        action: 'user.banned',
        meta: expect.objectContaining({ reportId: id }),
      }),
    ])
    expect(await db.query.auditLog.findMany({ where: eq(auditLog.targetId, id) })).toEqual([
      expect.objectContaining({
        action: 'takedown.remove',
        workspaceId: owner.workspaceId,
        meta: expect.objectContaining(enforcement),
      }),
    ])
    expect(await review(id, decision)).toMatchObject({ id, status: decision })
    expect((await download()).status).toBe(404)
    expect(storage.presignDownload).not.toHaveBeenCalled()
  },
)

it.each(['resolved', 'rejected'])(
  'requires escalation of a removed copyright report before a sensitive %s decision',
  async (status) => {
    const owner = await uploader()
    const actor = await signedIn(owner.userId)
    const id = await openReport(owner.url, { category: 'copyright' })
    expect(await remove(id, owner)).toMatchObject({ sensitive: false, banned: false })
    await expect(
      review(id, status, 'Sensitive finding', { sensitive: true }),
    ).rejects.toMatchObject({
      code: 'REPORT_SENSITIVE_ENFORCEMENT_REQUIRED',
    })
    const attempts = await Promise.allSettled([
      remove(id, owner, { sensitive: true }),
      remove(id, owner, { sensitive: true }),
    ])
    expect(
      attempts.filter((entry) => entry.status === 'fulfilled').map((entry) => entry.value),
    ).toEqual([
      expect.objectContaining({
        fileId: owner.fileId,
        userId: owner.userId,
        sensitive: true,
        banned: true,
      }),
    ])
    expect(attempts.find((entry) => entry.status === 'rejected')?.reason).toMatchObject({
      code: 'REPORT_ALREADY_REMOVED',
    })
    expect(
      await db.query.session.findFirst({ where: eq(session.token, actor.token) }),
    ).toBeUndefined()
    expect(
      await db.query.takedownReport.findFirst({ where: eq(takedownReport.id, id) }),
    ).toMatchObject({ status: 'open' })
    const actions = await db.select().from(auditLog).where(eq(auditLog.targetId, id))
    expect(actions.map((row) => row.action).sort()).toEqual([
      'takedown.escalate',
      'takedown.remove',
    ])
    const bans = await db.select().from(auditLog).where(eq(auditLog.targetId, owner.userId))
    expect(bans.filter((row) => row.action === 'user.banned')).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ reportId: id }) }),
    ])
    expect(await review(id, status, 'Sensitive finding', { sensitive: true })).toMatchObject({
      id,
      status,
    })
  },
)

it('requires a separate sensitive action when a different report already banned the uploader', async () => {
  const owner = await uploader()
  const rights = await openReport(owner.url, { category: 'copyright' })
  const safety = await openReport(owner.url, { category: 'adult_or_minor' })
  await remove(rights, owner)
  await remove(safety, owner)
  expect(await inspect(rights)).toMatchObject({ banned: true, sensitiveEnforced: false })
  await expect(
    review(rights, 'rejected', 'Safety finding', { sensitive: true }),
  ).rejects.toMatchObject({
    code: 'REPORT_SENSITIVE_ENFORCEMENT_REQUIRED',
  })
  await remove(rights, owner, { sensitive: true })
  expect(await inspect(rights)).toMatchObject({
    banned: true,
    sensitive: true,
    sensitiveEnforced: true,
  })
  expect(await review(rights, 'rejected')).toMatchObject({ status: 'rejected' })
  const bans = await db.select().from(auditLog).where(eq(auditLog.targetId, owner.userId))
  expect(bans.filter((row) => row.action === 'user.banned')).toHaveLength(1)
})

it('suspends a confirmed sensitive uploader on removal, invalidating the active session and its cache before review', async () => {
  for (const category of ['adult_or_minor', 'other'] as const) {
    const owner = await uploader()
    const actor = await signedIn(owner.userId)
    const auth = makeAuth(db)
    const tokenKey = `auth:${actor.token}`
    const listKey = `auth:active-sessions-${owner.userId}`
    cacheValues.set(
      listKey,
      JSON.stringify([{ token: actor.token, expiresAt: actor.expiresAt.getTime() }]),
    )
    cacheValues.set(tokenKey, 'cached-session')
    await expect(requireFreshSession({ db, auth, headers: actor.headers })).resolves.toMatchObject({
      user: { id: owner.userId },
    })
    const id = await openReport(owner.url, { category })
    expect(await remove(id, owner, { sensitive: category === 'other' })).toMatchObject({
      banned: true,
      sensitive: true,
    })
    await expect(requireFreshSession({ db, auth, headers: actor.headers })).rejects.toMatchObject({
      code: 'SESSION_REQUIRED',
    })
    expect(cacheValues.has(tokenKey)).toBe(false)
    expect(cacheValues.has(listKey)).toBe(false)
    if (category === 'other') {
      await db.update(user).set({ banned: false, banReason: null }).where(eq(user.id, owner.userId))
      await expect(review(id, 'resolved')).rejects.toMatchObject({
        code: 'REPORT_SENSITIVE_ENFORCEMENT_REQUIRED',
      })
      await remove(id, owner, { sensitive: true })
      await review(id, 'resolved')
      expect(await inspect(id)).toMatchObject({ banned: true })
      const bans = await db.select().from(auditLog).where(eq(auditLog.targetId, owner.userId))
      expect(bans.filter((row) => row.action === 'user.banned')).toHaveLength(2)
      continue
    }
    expect(
      await db.query.takedownReport.findFirst({ where: eq(takedownReport.id, id) }),
    ).toMatchObject({ status: 'open' })
  }
})

it('counts three confirmed reports per verified owner across concurrent reviews and legacy case attribution', async () => {
  const owner = await uploader()
  const second = await uploader(owner.userId)
  const other = await uploader()
  const legacy = await openReport(owner.url, { status: 'resolved' })
  await remove(legacy, owner)
  const rejected = await openReport(owner.url)
  await remove(rejected, owner)
  await review(rejected, 'rejected')
  const unrelated = await openReport(other.url)
  await remove(unrelated, other)
  await review(unrelated, 'resolved')
  expect(await inspect(legacy)).toMatchObject({ banned: false })
  const pending = await Promise.all([openReport(owner.url), openReport(second.url)])
  await remove(pending[0], owner)
  await remove(pending[1], second)
  await Promise.all(pending.map((id) => review(id, 'resolved')))
  expect(await inspect(legacy)).toMatchObject({ banned: true })
  expect(await inspect(unrelated)).toMatchObject({ banned: false })
  const bans = await db.select().from(auditLog).where(eq(auditLog.targetId, owner.userId))
  expect(bans.filter((row) => row.action === 'user.banned')).toHaveLength(1)
})

it('rolls back a self-ban and leaves the case available for a different reviewer', async () => {
  const owner = await uploader(adminId)
  const id = await openReport(owner.url, { category: 'adult_or_minor' })
  expect(await inspect(id)).toMatchObject({ protectedAdmin: true })
  await expect(remove(id, owner)).rejects.toMatchObject({ code: 'SELF_BAN_FORBIDDEN' })
  expect(await scoped(db, owner.workspaceId).findById(file, owner.fileId)).toMatchObject({
    reviewStatus: null,
  })
  expect(await db.select().from(auditLog).where(eq(auditLog.targetId, id))).toHaveLength(0)
})

it('requires a prior takedown for either decision on an identified rights or safety report', async () => {
  const owner = await uploader()
  const decoy = await uploader()
  for (const category of ['copyright', 'likeness', 'adult_or_minor'] as const) {
    const id = await openReport(owner.url, { category })
    for (const status of ['rejected', 'resolved']) {
      await expect(
        review(id, status, 'Checked', { verifiedUrl: 'https://outside.example/' }),
      ).rejects.toMatchObject({ code: 'REPORT_REMOVAL_REQUIRED' })
    }
    await expect(remove(id, decoy, { verifiedUrl: decoy.url })).rejects.toMatchObject({
      code: 'REPORT_TARGET_UNVERIFIED',
    })
    await remove(id, owner)
    expect(await review(id, 'rejected')).toMatchObject({ status: 'rejected' })
  }
  const manual = await openReport('https://outside.example/', { category: 'other' })
  await expect(
    review(manual, 'rejected', 'Checked', { sensitive: true, verifiedUrl: decoy.url }),
  ).rejects.toMatchObject({ code: 'REPORT_REMOVAL_REQUIRED' })
  expect(await inspect(manual, decoy.url)).toMatchObject({ banned: false })
  const offSite = await openReport('https://outside.example/', { category: 'adult_or_minor' })
  expect(await review(offSite, 'rejected')).toMatchObject({ status: 'rejected' })
  const ordinary = await openReport(decoy.url, { category: 'other' })
  expect(await review(ordinary, 'rejected')).toMatchObject({ status: 'rejected' })
})

it('records an accepted blocked-picture appeal once, separately from rejected complaints and uploader enforcement', async () => {
  const owner = await uploader()
  const id = await openReport(null, {
    category: 'other',
    description: 'My picture was blocked in error.',
  })
  const attempts = await Promise.allSettled([
    review(id, 'appeal_upheld'),
    review(id, 'appeal_upheld'),
  ])
  expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  expect(attempts.find((result) => result.status === 'rejected')?.reason).toMatchObject({
    code: 'REPORT_NOT_OPEN',
  })
  expect(
    await db.query.takedownReport.findFirst({ where: eq(takedownReport.id, id) }),
  ).toMatchObject({
    status: 'rejected',
    resolutionNote: 'Private review note',
    resolvedBy: adminId,
    resolvedAt: expect.any(Date),
  })
  const audit = await db
    .select({ action: auditLog.action, meta: auditLog.meta })
    .from(auditLog)
    .where(eq(auditLog.targetId, id))
  expect(audit).toEqual([
    { action: 'takedown.review', meta: { status: 'rejected', decision: 'appeal_upheld' } },
  ])
  const list = listAdminTakedownReports as (
    input: unknown,
  ) => ReturnType<typeof listAdminTakedownReports>
  const appeals = await list({ context, data: { status: 'appeal_upheld' } })
  expect(appeals.rows.find((row) => row.id === id)).toMatchObject({
    status: 'appeal_upheld',
    enforcement: null,
  })
  const rejected = await list({ context, data: { status: 'rejected' } })
  expect(rejected.rows.some((row) => row.id === id)).toBe(false)
  await expect(remove(id, owner, { verifiedUrl: owner.url })).rejects.toMatchObject({
    code: 'REPORT_NOT_OPEN',
  })
})

it('reserves the appeal decision for Other reports without sensitive content or a recorded removal', async () => {
  const owner = await uploader()
  for (const category of ['copyright', 'likeness', 'adult_or_minor', 'humiliating'] as const) {
    const id = await openReport(owner.url, { category })
    await expect(review(id, 'appeal_upheld')).rejects.toMatchObject({
      code: 'REPORT_APPEAL_UNAVAILABLE',
    })
  }
  const id = await openReport(owner.url, { category: 'other' })
  await expect(review(id, 'appeal_upheld', 'Checked', { sensitive: true })).rejects.toMatchObject({
    code: 'REPORT_APPEAL_UNAVAILABLE',
  })
  await remove(id, owner)
  await expect(review(id, 'appeal_upheld')).rejects.toMatchObject({
    code: 'REPORT_APPEAL_UNAVAILABLE',
  })
})
