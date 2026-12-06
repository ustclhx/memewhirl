import { auditLog, TAKEDOWN_STATUSES, takedownReport, user } from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import { createServerFn } from '@tanstack/react-start'
import { and, asc, eq, exists, not, sql } from 'drizzle-orm'
import { z } from 'zod'
import { adminAction, withAdminAction } from './action.server.ts'
import { adminMiddleware } from './admin.functions.ts'
import { ADMIN_MAX_OFFSET, ADMIN_PAGE_SIZE } from './list.ts'
import {
  enforcementMeta,
  enforcementOwner,
  inspectTakedownTarget,
  removalForReport,
  removeTakedownTarget,
  reviewTakedown,
} from './takedown-enforcement.server.ts'

export const listAdminTakedownReports = createServerFn({ method: 'GET' })
  .middleware([adminMiddleware])
  .validator(
    z.strictObject({
      status: z.enum([...TAKEDOWN_STATUSES, 'appeal_upheld']).default('open'),
      offset: z.int().min(0).max(ADMIN_MAX_OFFSET).default(0),
    }),
  )
  .handler(async ({ context, data }) => {
    const appeal = exists(
      context.db
        .select({ id: auditLog.id })
        // biome-ignore lint/plugin: 后台按工单查询全局复核记录，图片申诉无需关联空间或作品。
        .from(auditLog)
        .where(
          and(
            eq(auditLog.targetType, 'takedown_report'),
            eq(auditLog.targetId, sql`${takedownReport.id}::text`),
            eq(auditLog.action, 'takedown.review'),
            sql`${auditLog.meta}->>'decision' = 'appeal_upheld'`,
          ),
        ),
    )
    const status = data.status === 'appeal_upheld' ? 'rejected' : data.status
    const rows = await context.db
      .select({
        id: takedownReport.id,
        category: takedownReport.category,
        enforcement: enforcementMeta,
        targetUrl: takedownReport.targetUrl,
        description: takedownReport.description,
        createdAt: takedownReport.createdAt,
        resolvedAt: takedownReport.resolvedAt,
        resolvedBy: takedownReport.resolvedBy,
        resolutionNote: takedownReport.resolutionNote,
      })
      .from(takedownReport)
      .leftJoin(auditLog, removalForReport)
      .leftJoin(user, enforcementOwner)
      .where(
        and(
          eq(takedownReport.status, status),
          data.status === 'appeal_upheld' ? appeal : undefined,
          data.status === 'rejected' ? not(appeal) : undefined,
        ),
      )
      .orderBy(asc(takedownReport.id))
      .offset(data.offset)
      .limit(ADMIN_PAGE_SIZE + 1)
    return {
      rows: rows.slice(0, ADMIN_PAGE_SIZE).map((row) => ({ ...row, status: data.status })),
      hasMore: rows.length > ADMIN_PAGE_SIZE,
    }
  })

export const viewAdminTakedownContact = createServerFn({ method: 'POST' })
  .middleware([adminMiddleware])
  .validator(z.strictObject({ id: z.uuid() }))
  .handler(
    adminAction('takedown.view_contact', async ({ tx, data, audit }) => {
      const [contact] = await tx
        .select({ contactEmail: takedownReport.contactEmail })
        .from(takedownReport)
        .where(eq(takedownReport.id, data.id))
      if (!contact) throw new AppError('NOT_FOUND', 'Report not found.', { status: 404 })
      await audit({
        action: 'takedown.view_contact',
        targetType: 'takedown_report',
        targetId: data.id,
      })
      return contact
    }),
  )

export const reviewAdminTakedownReport = createServerFn({ method: 'POST' })
  .middleware([adminMiddleware])
  .validator(
    z.strictObject({
      id: z.uuid(),
      status: z.enum(['resolved', 'rejected', 'appeal_upheld']),
      resolutionNote: z.string().trim().min(1).max(2000),
      verifiedUrl: z.string().trim().max(2048).optional(),
      sensitive: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const result = await withAdminAction(
      context,
      {
        name: 'takedown.review',
        input: { status: data.status },
      },
      (scope) => reviewTakedown(scope, data),
    )
    await result.flush?.()
    return result.review
  })

export const inspectAdminTakedownTarget = createServerFn({ method: 'POST' })
  .middleware([adminMiddleware])
  .validator(z.strictObject({ id: z.uuid(), verifiedUrl: z.string().trim().max(2048).optional() }))
  .handler(({ context, data }) =>
    inspectTakedownTarget(context.db, context.admin.id, data.id, data.verifiedUrl),
  )

export const removeAdminTakedownContent = createServerFn({ method: 'POST' })
  .middleware([adminMiddleware])
  .validator(
    z.strictObject({
      id: z.uuid(),
      verifiedUrl: z.string().trim().max(2048).optional(),
      expectedFileId: z.uuid(),
      expectedUserId: z.uuid(),
      sensitive: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const result = await withAdminAction(context, 'takedown.remove', (scope) =>
      removeTakedownTarget(scope, data),
    )
    await result.flush?.()
    await result.invalidate?.()
    return result.enforcement
  })
