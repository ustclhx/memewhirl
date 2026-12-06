import { type Database, submitTakedownReport } from '@memewhirl/db'
import { newId } from '@memewhirl/shared'
import { afterEach, expect, it, vi } from 'vitest'
import { handleTakedownReport } from './http.ts'
import { reportNetworkHash } from './network.server.ts'

vi.mock('@memewhirl/db', async (original) => ({
  ...(await original<typeof import('@memewhirl/db')>()),
  submitTakedownReport: vi.fn(),
}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
const id = newId()
const report = {
  category: 'likeness',
  description: 'I appear in this video.',
  contactEmail: 'person@example.test',
  declaration: true,
}
function request(body: unknown) {
  return new Request('https://example.test/api/reports/takedown', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-turnstile-token': 'test-token' },
    body: JSON.stringify(body),
  })
}
const send = vi.fn().mockResolvedValue(undefined)
const runtime = {
  db: {} as Database,
  requestMeta: { requestId: 'test', clientIp: '192.0.2.10' },
  config: { TURNSTILE_SECRET_KEY: 'test-secret', BETTER_AUTH_SECRET: 'test-key' },
  eventsQueue: { available: true as const, value: { send, sendBatch: vi.fn() } },
}
function verification(action: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ success: true, action })),
  )
}
it('accepts an anonymous report and sends only its reference to operations', async () => {
  verification('takedown_report')
  vi.mocked(submitTakedownReport).mockImplementationOnce(async (_db, _report, enqueue) => {
    await enqueue({} as Parameters<typeof enqueue>[0], id)
    return id
  })
  const response = await handleTakedownReport(request(report), runtime)
  expect(response.status).toBe(201)
  expect(await response.json()).toEqual({ ok: true, reportId: id })
  expect(send).toHaveBeenCalledWith({
    v: 1,
    operations: [{ event: 'takedown.received', sourceId: id }],
  })
  expect(vi.mocked(submitTakedownReport).mock.calls[0]?.[1]).toMatchObject({
    ...report,
    networkHash: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
})

it('tells visitors to retry when report notifications are unavailable', async () => {
  const response = await handleTakedownReport(request(report), {
    ...runtime,
    eventsQueue: { available: false },
  })
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({
    error: {
      code: 'CAPABILITY_UNAVAILABLE',
      message: 'Reports are temporarily unavailable. Please try again later.',
    },
  })
  expect(submitTakedownReport).not.toHaveBeenCalled()
})

it('rejects a token for the gallery report endpoint before saving', async () => {
  verification('studio_report')
  const response = await handleTakedownReport(request(report), runtime)
  expect(response.status).toBe(403)
  expect(submitTakedownReport).not.toHaveBeenCalled()
})

const bodyLimit = 16 * 1024
const paddedReport = () => {
  const json = JSON.stringify({ ...report, description: '我的作品' })
  return json + ' '.repeat(bodyLimit - new TextEncoder().encode(json).byteLength)
}

it('accepts a JSON report of exactly 16 KiB including multibyte characters', async () => {
  verification('takedown_report')
  vi.mocked(submitTakedownReport).mockResolvedValueOnce(id)
  const base = request(report)
  const response = await handleTakedownReport(new Request(base, { body: paddedReport() }), runtime)
  expect(response.status).toBe(201)
  expect(submitTakedownReport).toHaveBeenCalledOnce()
})

it.each([null, '1'])('stops an oversized stream with Content-Length %s', async (declared) => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const cancel = vi.fn()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(paddedReport()))
      controller.enqueue(new Uint8Array([32]))
    },
    cancel,
  })
  const base = request(report)
  if (declared !== null) base.headers.set('content-length', declared)
  const init = { body: stream, duplex: 'half' as const }
  const response = await handleTakedownReport(new Request(base, init), runtime)
  expect(response.status).toBe(413)
  expect(cancel).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
  expect(submitTakedownReport).not.toHaveBeenCalled()
})

it('rejects an oversized declared length before reading the report', async () => {
  const base = request(report)
  base.headers.set('content-length', String(bodyLimit + 1))
  const response = await handleTakedownReport(base, runtime)
  expect(response.status).toBe(413)
  expect(submitTakedownReport).not.toHaveBeenCalled()
})

it.each([
  { declaration: false },
  { description: '' },
  { description: undefined, targetUrl: 'javascript:alert(1)' },
])('requires a declaration and a link or description', async (invalid) => {
  const response = await handleTakedownReport(request({ ...report, ...invalid }), runtime)
  expect(response.status).toBe(400)
  expect(submitTakedownReport).not.toHaveBeenCalled()
})

it('groups IPv4 /24, mapped IPv4 and compressed IPv6 /64 consistently', () => {
  const hash = (ip: string) => reportNetworkHash(ip, 'test')
  expect(hash('::ffff:192.0.2.255')).toBe(hash('192.0.2.1'))
  expect(hash('192.0.3.1')).not.toBe(hash('192.0.2.1'))
  expect(hash('2001:db8::1')).toBe(hash('2001:0db8:0000:0000:1234:0000:0000:1'))
  expect(hash('2001:db8:0:1::1')).not.toBe(hash('2001:db8::1'))
  expect(hash('not-an-address')).toBeNull()
})
