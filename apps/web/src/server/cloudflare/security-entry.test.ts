import { AppError } from '@memewhirl/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  checkEnv: vi.fn(),
  start: vi.fn(),
  capture: vi.fn(),
  projectGate: vi.fn(),
  meta: { requestId: 'server-generated-request-id', clientIp: '198.51.100.1' },
}))
vi.mock('@tanstack/react-start/server', () => ({
  createStartHandler: () => mocks.start,
  defaultStreamHandler: vi.fn(),
}))
vi.mock('@memewhirl/platform/cloudflare', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createCloudflareRequestMetadata: () => mocks.meta,
}))
vi.mock('../../server/cloudflare/env.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  checkEnv: mocks.checkEnv,
}))
vi.mock('../project-gate.ts', () => ({ staticFirst: true, gateProjectRequest: mocks.projectGate }))
vi.mock('../../server/cloudflare/sentry.ts', () => ({
  instrumentWeb: (handler: unknown) => handler,
  captureServerError: mocks.capture,
  sentryEnabled: () => false,
}))
vi.mock('../../node/request-runtime.ts', () => ({
  requestWebRuntime: () => ({
    config: {},
    requestMeta: mocks.meta,
    observability: { captureError: mocks.capture },
  }),
}))
vi.mock('../../features/admin/gate.ts', () => ({ gateAdminRequest: (request: Request) => request }))
vi.mock('../../features/api-keys/gate.ts', () => ({
  gatePublicApiRequest: () => null,
  isPublicApiPath: () => false,
}))
vi.mock('../../features/i18n/gate.ts', () => ({ gateLocaleRequest: (request: Request) => request }))
vi.mock('../../features/i18n/request.server.ts', () => ({
  localizeRequest: (_request: unknown, _runtime: unknown, next: () => unknown) => next(),
}))

import node from '../../server.node.ts'
import cloudflare from '../../server.ts'

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllEnvs()
})

function assertHeaders(response: Response, https: boolean) {
  expect(response.headers.get('x-request-id')).toBe(mocks.meta.requestId)
  expect(response.headers.get('x-frame-options')).toBe('DENY')
  expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  expect(response.headers.get('referrer-policy')).toBe('strict-origin')
  expect(response.headers.has('strict-transport-security')).toBe(https)
  expect(response.headers.get('content-security-policy-report-only')).toContain(
    "frame-ancestors 'none'",
  )
}

describe.each(['cloudflare', 'node'] as const)('%s 响应入口安全头', (target) => {
  const call = (https = true) => {
    const request = new Request(`${https ? 'https' : 'http'}://example.test/login`, {
      headers: { 'x-request-id': 'forged' },
    })
    return target === 'node'
      ? node.fetch(request)
      : cloudflare.fetch(
          request as Parameters<typeof cloudflare.fetch>[0],
          {} as Cloudflare.Env,
          {} as ExecutionContext,
        )
  }
  it('只读重定向补头并保留 Location', async () => {
    const response = Response.redirect('https://example.test/next')
    mocks.start.mockResolvedValue(response)
    mocks.checkEnv.mockReturnValue(response)
    const result = await call(false)
    expect(result.status).toBe(302)
    expect(result.headers.get('location')).toBe('https://example.test/next')
    assertHeaders(result, false)
    expect(response.headers.has('x-frame-options')).toBe(false)
  })
  it('内部 AppError 顶层响应不暴露 code 或详情', async () => {
    const error = new AppError('PRIVATE_CREDIT_FAILURE', 'private failure', {
      status: 503,
      publicDetails: { secret: 'private' },
      expose: false,
    })
    mocks.start.mockRejectedValue(error)
    mocks.checkEnv.mockImplementation(() => {
      throw error
    })
    const response = await call()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Internal error' },
    })
    // Cloudflare 的 instrumentWeb 在此测试中为透传；上报由独立 Sentry 测试验证。
    if (target === 'node') expect(mocks.capture).toHaveBeenCalledWith(error)
    assertHeaders(response, true)
  })
  it.each([new Error('private failure'), new AppError('DENIED', 'Denied', { status: 403 })])(
    '异常响应仍带安全头及可信请求 ID',
    async (error) => {
      mocks.start.mockRejectedValue(error)
      mocks.checkEnv.mockImplementation(() => {
        throw error
      })
      const response = await call()
      expect(response.status).toBe(error instanceof AppError ? 403 : 500)
      assertHeaders(response, true)
      expect(await response.text()).not.toContain('private failure')
    },
  )
})

describe.each(['cloudflare', 'node'] as const)('%s 入口的请求日志', (target) => {
  // 只为通过运行时的环境解析，值都是占位
  const env = {
    APP_URL: 'https://example.test',
    BETTER_AUTH_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    TURNSTILE_SECRET_KEY: 'secret',
    CACHE: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
    EMAIL_QUEUE: { send: vi.fn() },
    HYPERDRIVE: { connectionString: 'postgres://u:p@localhost:5432/db' },
    RL_AI: { limit: vi.fn() },
    RL_AUTH: { limit: vi.fn() },
  } as unknown as Cloudflare.Env
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([
    ['/fake-key-0001.txt', '/{key}.txt'],
    ['/%5Cfoo%5Cbar/fake-key-0001.txt', '/{key}.txt'],
    ['/sitemap.xml', '/sitemap.xml'],
  ])('%s 记作 %s', async (path, logged) => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line) => void lines.push(String(line)))
    // Workers 自带的缓存接口，插件前置处理会取用
    vi.stubGlobal('caches', { default: { match: vi.fn(), put: vi.fn() } })
    mocks.checkEnv.mockReturnValue(null)
    mocks.start.mockResolvedValue(new Response('Not Found', { status: 404 }))
    const request = new Request(`https://example.test${path}`)
    await (target === 'node'
      ? node.fetch(request)
      : cloudflare.fetch(
          request as Parameters<typeof cloudflare.fetch>[0],
          env,
          {} as ExecutionContext,
        ))
    const line = lines.find((text) => text.includes('"http.request"')) ?? '{}'
    expect(JSON.parse(line)).toMatchObject({ path: logged, status: 404 })
    expect(lines.join()).not.toContain('fake-key')
  })
})

describe('Cloudflare 入口的项目闸门', () => {
  it('环境校验失败时钩子仍先执行，其响应按静态响应补安全头', async () => {
    mocks.checkEnv.mockReturnValue(new Response('Internal Server Error', { status: 500 }))
    mocks.projectGate.mockReturnValue(Response.redirect('https://example.test/about', 301))
    const response = await cloudflare.fetch(
      new Request('https://example.test/zh/about') as Parameters<typeof cloudflare.fetch>[0],
      {} as Cloudflare.Env,
      {} as ExecutionContext,
    )
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('https://example.test/about')
    expect(mocks.projectGate).toHaveBeenCalledWith(
      expect.any(Request),
      expect.objectContaining({ envValid: false }),
    )
    assertHeaders(response, true)
    expect(mocks.start).not.toHaveBeenCalled()
  })
})

describe('Cloudflare 入口的爬虫上报', () => {
  const env = { PVUV_SITES: 'example.test=site_test', PVUV_INGEST_TOKEN: 'ingest-token' }
  const call = async (
    vars: object,
    path = '/',
    userAgent = 'ChatGPT-User/1.0',
    waitUntil?: (promise: Promise<unknown>) => void,
  ) => {
    const pending: Promise<unknown>[] = []
    const response = await cloudflare.fetch(
      new Request(`https://example.test${path}`, {
        headers: { 'user-agent': userAgent },
      }) as Parameters<typeof cloudflare.fetch>[0],
      vars as Cloudflare.Env,
      {
        waitUntil:
          waitUntil ??
          ((promise: Promise<unknown>) => {
            pending.push(promise)
          }),
      } as unknown as ExecutionContext,
    )
    return { response, pending }
  }
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['500', () => Promise.resolve(new Response('boom', { status: 500 }))],
    ['超时', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
  ])('上报 %s 时页面照常 200，上报只在 waitUntil 里', async (_label, reply) => {
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(reply)
    mocks.projectGate.mockReturnValue(new Response('<html></html>'))
    const { response, pending } = await call(env)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<html></html>')
    expect(pending).toHaveLength(1)
    await expect(Promise.all(pending)).resolves.toBeDefined()
    expect(send).toHaveBeenCalledExactlyOnceWith(
      'https://api.pvuv.ai/v1/sites/site_test/crawler_hits',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it.each(['fetch', 'waitUntil'])('上报的 %s 同步抛错时，状态、头与正文照常返回', async (stage) => {
    // CSP 里的 nonce 每次请求不同，固定后才能逐个比较响应头
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000')
    const fail = () => {
      throw new Error('sync')
    }
    const send = vi.spyOn(globalThis, 'fetch')
    if (stage === 'fetch') send.mockImplementation(fail)
    else send.mockResolvedValue(new Response('{}'))
    mocks.projectGate.mockImplementation(
      () =>
        new Response('<html>page</html>', {
          status: 404,
          headers: { 'content-type': 'text/html', 'x-page': 'kept' },
        }),
    )
    const waitUntil = stage === 'waitUntil' ? fail : undefined
    const plain = (await call({ PVUV_SITES: env.PVUV_SITES })).response
    expect(send).not.toHaveBeenCalled()
    const { response } = await call(env, '/', undefined, waitUntil)
    expect(send).toHaveBeenCalledOnce()
    expect(response.status).toBe(404)
    expect(response.headers.get('x-page')).toBe('kept')
    expect([...response.headers]).toEqual([...plain.headers])
    expect(await response.text()).toBe(await plain.text())
  })

  it('上报的状态码取自最终响应', async () => {
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'))
    mocks.projectGate.mockReturnValue(new Response('Not Found', { status: 404 }))
    await call(env, '/missing')
    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body)).hits).toEqual([
      expect.objectContaining({ path: '/missing', status: 404 }),
    ])
  })

  it.each([
    ['未配置令牌', { PVUV_SITES: env.PVUV_SITES }, '/', undefined],
    ['访问域名未登记', { ...env, PVUV_SITES: 'other.test=site_test' }, '/', undefined],
    ['普通浏览器', env, '/', 'Mozilla/5.0 Chrome/131.0 Safari/537.36'],
    ['应用区', env, '/account', undefined],
    ['静态资源', env, '/assets/missing.js', undefined],
  ])('%s时不上报', async (_label, vars, path, userAgent) => {
    const send = vi.spyOn(globalThis, 'fetch')
    mocks.projectGate.mockReturnValue(new Response('<html></html>'))
    const { pending } = await call(vars, path, userAgent)
    expect(pending).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
  })
})

it.each([
  ['DE', true],
  ['GB', true],
  ['NO', true],
  ['GP', true],
  ['US', false],
] as const)('%s 访客收到按本次请求处理的预渲染首页', async (country, blocked) => {
  // Vitest 里 DEV 默认为 true；测线上查找预渲染页的方式
  vi.stubEnv('DEV', false)
  const html = '<!DOCTYPE html><html lang="en"><body>Home</body></html>'
  const assetHeaders = {
    'content-type': 'text/html',
    'cache-control': 'public, max-age=300',
    etag: '"build"',
    'content-length': String(html.length),
  }
  const fetch = vi.fn((_request: Request) => new Response(html, { headers: assetHeaders }))
  const response = await cloudflare.fetch(
    new Request('https://example.test/', {
      headers: {
        'cf-ipcountry': country,
        accept: 'text/html',
        'if-none-match': '"build"',
      },
    }) as Parameters<typeof cloudflare.fetch>[0],
    { ASSETS: { fetch } } as unknown as Cloudflare.Env,
    {} as ExecutionContext,
  )
  expect(response.status).toBe(200)
  expect((await response.text()).includes('data-no-first-touch')).toBe(blocked)
  expect(response.headers.get('cache-control')).toBe(
    blocked ? 'private, no-cache' : assetHeaders['cache-control'],
  )
  expect(response.headers.get('etag')).toBe(blocked ? null : assetHeaders.etag)
  expect(response.headers.get('content-length')).toBe(
    blocked ? null : assetHeaders['content-length'],
  )
  expect(fetch.mock.calls[0]?.[0].headers.get('if-none-match')).toBe(
    blocked ? null : assetHeaders.etag,
  )
})
