import { getCreditBalance } from '@memewhirl/credits'
import { AppError } from '@memewhirl/shared'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { getWebRuntime } from '../../server/runtime.ts'
import { resolveDefaultWorkspace } from '../../server/workspace-context.ts'
import { readRequestSession } from '../i18n/session.server.ts'

export interface MemeAccount {
  /** 个人空间：上传与「我的作品」都在这里（梗生成固定用个人空间，design D2） */
  readonly workspaceId: string
  readonly workspaceSlug: string
  /** 可用积分（已扣除欠款） */
  readonly balance: number
}

/**
 * 页头积分标签与生成页共用：未登录返回 null，不跳转登录页（生成页允许未登录浏览）。
 * 页头只在客户端有登录信号时调用，公开页不为匿名访客查库（Neon 成本基线）。
 */
export const getMemeAccount = createServerFn({ method: 'GET' }).handler(
  async (): Promise<MemeAccount | null> => {
    const { db, auth } = getWebRuntime()
    let userId: string
    try {
      const session = await readRequestSession({ auth, db, headers: getRequest().headers })
      userId = session.user.id
    } catch (error) {
      if (error instanceof AppError && (error.status === 401 || error.status === 403)) return null
      throw error
    }
    const personal = await resolveDefaultWorkspace(db, { id: userId }, null)
    if (!personal) return null
    const { available, debt } = await getCreditBalance(db, personal.workspace.id)
    return {
      workspaceId: personal.workspace.id,
      workspaceSlug: personal.workspace.slug,
      balance: Math.max(0, available - debt),
    }
  },
)
