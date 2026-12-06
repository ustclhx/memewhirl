import { requireTurnstile, TURNSTILE_TOKEN_HEADER } from '@memewhirl/auth'
import { submitTakedownReport, TAKEDOWN_CATEGORIES } from '@memewhirl/db'
import { AppError, toErrorResponse } from '@memewhirl/shared'
import { log, withRequestId } from '@memewhirl/shared/log'
import { z } from 'zod'
import { getWebRuntime, type WebRuntime } from '../../server/runtime.ts'
import type { OperationsQueueMessage } from '../notifications/operations.ts'
import { reportNetworkHash } from './network.server.ts'

const input = z
  .strictObject({
    category: z.enum(TAKEDOWN_CATEGORIES),
    targetUrl: z
      .string()
      .trim()
      .max(2048)
      .pipe(z.url({ protocol: /^https?$/ }))
      .optional(),
    description: z.string().trim().min(1).max(4000).optional(),
    contactEmail: z.string().trim().max(254).pipe(z.email()),
    declaration: z.literal(true),
  })
  .refine((report) => report.targetUrl || report.description)
const headers = { 'cache-control': 'no-store' }
const reportingUnavailable = 'Reports are temporarily unavailable. Please try again later.'
const maxReportBytes = 16 * 1024

async function readReportBody(request: Request): Promise<unknown> {
  const tooLarge = () =>
    new AppError('PAYLOAD_TOO_LARGE', 'Your report is too long. Shorten it and try again.', {
      status: 413,
    })
  if (Number(request.headers.get('content-length')) > maxReportBytes) {
    void request.body?.cancel().catch(() => {})
    throw tooLarge()
  }
  const reader = request.body?.getReader()
  if (!reader) return null
  const bytes = new Uint8Array(maxReportBytes)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (length + value.byteLength > maxReportBytes) {
        void reader.cancel().catch(() => {})
        throw tooLarge()
      }
      bytes.set(value, length)
      length += value.byteLength
    }
    const contentType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    return contentType === 'application/json'
      ? JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
      : null
  } catch (error) {
    if (error instanceof AppError) throw error
    return null
  } finally {
    reader.releaseLock()
  }
}

type ReportRuntime = Pick<
  WebRuntime,
  'db' | 'eventsQueue' | 'transactionalEvents' | 'requestMeta'
> & {
  config: Pick<WebRuntime['config'], 'BETTER_AUTH_SECRET' | 'TURNSTILE_SECRET_KEY'>
}

export async function handleTakedownReport(
  request: Request,
  runtime: ReportRuntime = getWebRuntime(),
) {
  try {
    const body = input.safeParse(await readReportBody(request))
    if (!body.success)
      throw new AppError(
        'INVALID_INPUT',
        'Check the report type, your email, and the link or description. Confirm the declaration and try again.',
      )
    const ip = runtime.requestMeta.clientIp
    const networkHash = reportNetworkHash(ip, runtime.config.BETTER_AUTH_SECRET)
    if (!networkHash || !runtime.config.TURNSTILE_SECRET_KEY)
      throw new AppError('REPORT_UNAVAILABLE', reportingUnavailable, { status: 503 })
    const queue = runtime.eventsQueue
    if (!queue.available)
      throw new AppError('CAPABILITY_UNAVAILABLE', reportingUnavailable, { status: 503 })
    await requireTurnstile(
      runtime.config.TURNSTILE_SECRET_KEY,
      request.headers.get(TURNSTILE_TOKEN_HEADER),
      ip,
      { source: 'takedown-report', expectedAction: 'takedown_report' },
    )
    const reportId = await submitTakedownReport(
      runtime.db,
      { ...body.data, networkHash },
      async (tx, id) => {
        const message: OperationsQueueMessage = withRequestId({
          v: 1 as const,
          operations: [{ event: 'takedown.received' as const, sourceId: id }],
        })
        try {
          if (runtime.transactionalEvents) await runtime.transactionalEvents.enqueue(tx, message)
          else await queue.value.send(message)
        } catch {
          log.error('takedown.enqueue_failed', { reportId: id })
          throw new AppError(
            'REPORT_UNAVAILABLE',
            'Your report could not be submitted. Please try again.',
            { status: 503 },
          )
        }
      },
    )
    return Response.json({ ok: true, reportId }, { status: 201, headers })
  } catch (error) {
    if (!(error instanceof AppError)) log.error('takedown.submit_failed')
    const response = toErrorResponse(error)
    return Response.json(response.body, { status: response.status, headers })
  }
}
