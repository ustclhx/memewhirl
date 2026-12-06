import type { Database } from '@memewhirl/db'
import type { KeyValueStore } from '@memewhirl/platform'
import { AppError } from '@memewhirl/shared'
import { log } from '@memewhirl/shared/log'
import type { WebRuntime } from '../../server/runtime.ts'
import type { AdminTransaction } from './action.ts'

/** KV 写入在数据库提交后执行；失败仍由实时数据库守卫阻止失效会话。 */
function stagedCache(cache: KeyValueStore) {
  const pending: (() => Promise<void>)[] = []
  function get(key: string): Promise<string | null>
  function get<T>(key: string, type: 'json'): Promise<T | null>
  async function get<T>(key: string, type?: 'json'): Promise<T | string | null> {
    const value = key.startsWith('auth:active-sessions-') ? await cache.get(key) : null
    return value === null || type !== 'json' ? value : (JSON.parse(value) as T)
  }
  const staged: KeyValueStore = {
    get,
    put: async (...args: Parameters<KeyValueStore['put']>) => {
      pending.push(() => cache.put(...args))
    },
    delete: async (key: string) => {
      pending.push(() => cache.delete(key))
    },
  }
  return {
    cache: staged,
    flush: async () => {
      for (const action of pending) {
        try {
          await action()
        } catch (error) {
          log.warn('admin.auth.cache_cleanup_failed', {
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }
    },
  }
}

/** Better Auth 与工单/用户管理共用当前事务；缓存副作用由调用者在事务提交后刷新。 */
export async function nativeAdminRequest(
  runtime: Pick<WebRuntime, 'config' | 'createAuth' | 'cache'>,
  tx: AdminTransaction,
  headers: Headers,
  path: string,
  body: Record<string, unknown>,
) {
  const cache = stagedCache(runtime.cache)
  const auth = runtime.createAuth(tx as unknown as Database, cache.cache)
  const nativeHeaders = new Headers(headers)
  nativeHeaders.set('content-type', 'application/json')
  const response = await auth.handler(
    new Request(`${runtime.config.APP_URL}/api/auth${path}`, {
      method: 'POST',
      headers: nativeHeaders,
      body: JSON.stringify(body),
    }),
  )
  if (!response.ok) {
    const error = (await response.json()) as { code?: string; message?: string }
    throw new AppError(
      error.code ?? 'ADMIN_AUTH_FAILED',
      error.message ?? 'Auth operation failed',
      { status: response.status },
    )
  }
  return { auth, response, flush: cache.flush }
}
