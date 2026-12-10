import { requireFreshSession } from '@memewhirl/auth'
import { type Database, session, user } from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { WebRuntime } from '../../server/runtime.ts'
import { withAdminAction } from './action.server.ts'
import type { TemplateAdminActionName } from './actions.registry.ts'
import { nativeAdminRequest } from './auth-transaction.server.ts'
import { isPlatformAdmin, requireAdmin } from './guard.ts'
import { assertRealSession } from './impersonation.ts'

const bodySchema = (body: unknown) => {
  const parsed = z
    .object({ userId: z.uuid(), banReason: z.string().trim().max(2000).optional() })
    .safeParse(body)
  if (!parsed.success)
    throw new AppError('INVALID_INPUT', 'Valid user ID and reason are required', { status: 400 })
  return { userId: parsed.data.userId, reason: parsed.data.banReason ?? '' }
}

/** 原生 admin 插件入口对应的后台动作名（add-admin-step-up 入口清单） */
const AUTH_ACTIONS = {
  '/admin/ban-user': 'user.ban',
  '/admin/unban-user': 'user.unban',
  '/admin/impersonate-user': 'user.impersonate',
  '/admin/stop-impersonating': 'user.impersonate.stop',
} as const satisfies Record<string, TemplateAdminActionName>

function authActionName(path: string) {
  if (!Object.hasOwn(AUTH_ACTIONS, path))
    throw new AppError('NOT_FOUND', 'Not Found', { status: 404 })
  return AUTH_ACTIONS[path as keyof typeof AUTH_ACTIONS]
}

/** 原生 admin 插件的会话 / 用户写入使用同一 Drizzle 事务，审计失败则一并回滚。 */
export async function executeAdminAuthAction(options: {
  db: Database
  runtime: WebRuntime
  headers: Headers
  path: string
  body?: unknown
}) {
  const { db, headers, path, runtime } = options
  const action = authActionName(path)
  const ip = runtime.requestMeta.clientIp
  const stopping = path === '/admin/stop-impersonating'
  const fresh = stopping
    ? await requireFreshSession({ auth: runtime.createAuth(db), db, headers }).catch(
        (error: unknown) => {
          if (error instanceof AppError && [401, 403].includes(error.status))
            throw new AppError('NOT_FOUND', 'Not Found', { status: 404 })
          throw error
        },
      )
    : await requireAdmin({ auth: runtime.createAuth(db), db, headers })
  if (!stopping) assertRealSession(fresh.session)
  const adminId = stopping ? fresh.session.impersonatedBy : fresh.user.id
  if (!adminId) throw new AppError('NOT_FOUND', 'Not Found', { status: 404 })
  const input = stopping ? { userId: fresh.user.id, reason: '' } : bodySchema(options.body)
  const response = await withAdminAction(
    // 结束模拟时只有被模拟用户的会话；该动作从不要求重新验证。
    { db, admin: { id: adminId }, ip, session: { id: fresh.session.id, userId: fresh.user.id } },
    action,
    async ({ tx, audit }) => {
      const [current] = await tx
        .select()
        .from(session)
        .where(eq(session.id, fresh.session.id))
        .for('share')
      if (!current || current.expiresAt <= new Date())
        throw new AppError('SESSION_REQUIRED', 'Session expired', { status: 401 })
      const [target] = await tx.select().from(user).where(eq(user.id, input.userId)).for('update')
      if (!target) throw new AppError('NOT_FOUND', 'User not found', { status: 404 })
      if (path === '/admin/impersonate-user' && isPlatformAdmin(target.role))
        throw new AppError('IMPERSONATE_ADMIN_FORBIDDEN', 'Cannot impersonate administrators', {
          status: 403,
        })
      if (path === '/admin/ban-user' && input.userId === adminId)
        throw new AppError('SELF_BAN_FORBIDDEN', 'Cannot ban yourself', { status: 403 })
      if (
        (path === '/admin/ban-user' || path === '/admin/unban-user') &&
        (!input.reason || input.reason.length > 2000)
      )
        throw new AppError('REASON_REQUIRED', 'A reason is required', { status: 400 })
      const native = await nativeAdminRequest(
        runtime,
        tx,
        headers,
        path,
        stopping ? {} : { userId: input.userId, banReason: input.reason },
      )
      // 退出后必须恢复到有效的原管理员会话，不能由失效的 backup cookie 恢复权限。
      if (stopping) {
        const restoredHeaders = new Headers(headers)
        const cookies = new Map<string, string>()
        for (const cookie of native.response.headers.getSetCookie()) {
          const part = cookie.split(';')[0] ?? ''
          cookies.set(part.slice(0, part.indexOf('=')), part)
        }
        restoredHeaders.set('cookie', [...cookies.values()].join('; '))
        const restored = await requireAdmin({
          auth: native.auth,
          db: tx as unknown as Database,
          headers: restoredHeaders,
        })
        if (restored.user.id !== adminId)
          throw new AppError('NOT_FOUND', 'Not Found', { status: 404 })
      }
      await audit({
        action: stopping
          ? 'user.impersonation.ended'
          : path === '/admin/impersonate-user'
            ? 'user.impersonation.started'
            : path === '/admin/ban-user'
              ? 'user.banned'
              : 'user.unbanned',
        targetType: 'user',
        targetId: input.userId,
        meta: {
          userId: input.userId,
          actualAdminId: adminId,
          reason: input.reason,
          ...(path.includes('ban-user')
            ? { previousBanned: target.banned, previousReason: target.banReason }
            : {}),
        },
      })
      return native
    },
    { lockUsers: [input.userId] },
  )
  await response.flush()
  return response.response
}
