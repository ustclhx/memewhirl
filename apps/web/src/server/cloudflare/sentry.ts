import { AppError } from '@memewhirl/shared'
import { getLogContext, sentryBeforeSend } from '@memewhirl/shared/log'
import {
  type CloudflareOptions,
  captureException,
  type ErrorEvent,
  type EventHint,
  getClient,
  withSentry,
} from '@sentry/cloudflare'
import { isNotFound, isRedirect } from '@tanstack/react-router'
import { requestLogPath, requestLogUrl } from '../../features/seo/indexnow-key.ts'

export function sentryEnabled(env: Pick<Cloudflare.Env, 'SENTRY_DSN' | 'SENTRY_ENVIRONMENT'>) {
  return Boolean(
    env.SENTRY_DSN &&
      (env.SENTRY_ENVIRONMENT === 'staging' ||
        env.SENTRY_ENVIRONMENT === 'production' ||
        env.SENTRY_ENVIRONMENT === 'smoke'),
  )
}

export function sentryOptions(env: Cloudflare.Env): CloudflareOptions {
  return {
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT,
    release: __APP_VERSION__,
    dist: 'web',
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0,
    beforeSend: webBeforeSend,
  }
}

/**
 * 在共用过滤之后，把 IndexNow 密钥文件地址（及其变体）的路径换成路由模板，与请求日志同一规则；
 * 其他路径保持原样，便于定位。
 */
export function webBeforeSend(event: ErrorEvent, hint?: EventHint): ErrorEvent {
  const scrubbed = sentryBeforeSend(event, hint)
  const url = scrubbed.request?.url
  const transaction = scrubbed.transaction
  return {
    ...scrubbed,
    ...(typeof url === 'string'
      ? { request: { ...scrubbed.request, url: requestLogUrl(url) } }
      : {}),
    ...(typeof transaction === 'string'
      ? { transaction: transaction.replace(/\/\S*/, (path) => requestLogPath(path)) }
      : {}),
  }
}

/** 没有 DSN 或本地环境时连 SDK 初始化也跳过；withSentry 会原地修改 handler，必须复制。 */
type WebHandler = { fetch: NonNullable<ExportedHandler<Cloudflare.Env>['fetch']> }

export function instrumentWeb(handler: WebHandler): WebHandler {
  let instrumented: WebHandler | undefined
  return {
    ...handler,
    fetch(request, env, ctx) {
      if (!sentryEnabled(env)) return handler.fetch(request, env, ctx)
      instrumented ??= withSentry(sentryOptions, { ...handler })
      return instrumented.fetch(request, env, ctx)
    },
  }
}

/** Start 会把 server function 错误序列化为响应，须在框架吞掉异常前采集。 */
export function captureServerError(error: unknown): void {
  if (!getClient() || isNotFound(error) || isRedirect(error)) return
  if (error instanceof AppError && error.status < 500) return
  const { requestId, workspaceId, userId } = getLogContext()
  captureException(error, { tags: { requestId, workspaceId, userId } })
}
