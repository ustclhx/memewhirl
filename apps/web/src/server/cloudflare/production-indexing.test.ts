// @vitest-environment node
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 正式站打开收录时的端到端请求检查：
// 端到端浏览器套件跑在本地 dev 服务器上，整站不收录（e2e/seo.spec.ts 只覆盖那一半）；
// 这里把构建时写死的两个常量切到 production + on，直接走真实的 Cloudflare / Node 请求入口
// （server.ts / server.node.ts）与真实路由树（getRouter + 真实路由 head / server handler / SSR HTML），
// 核对公开页、预渲染静态页、私密区、分享页和 /robots.txt 的真实 HTML 与 X-Robots-Tag 响应头。

const requestState = vi.hoisted(() => {
  ;(globalThis as Record<string, unknown>).__PRICING_SNAPSHOT__ = { plans: [], prices: [] }
  ;(globalThis as Record<string, unknown>).__APP_VERSION__ = '0.0.0-test'
  return {
    current: new Request('https://site.example/'),
    handleStart: null as null | ((request: Request) => Promise<Response>),
  }
})

vi.mock('../../styles/app.css?url', () => ({ default: '/assets/app.css' }))
vi.mock('cloudflare:workflows', () => ({
  NonRetryableError: class NonRetryableError extends Error {},
}))
vi.mock('content-collections', () => ({
  allDocs: [],
  allGuides: [],
  allLegalPages: [],
  allPosts: [],
}))
vi.mock('@tanstack/react-start/server', () => ({
  createStartHandler: () => (request: Request) => {
    if (!requestState.handleStart) throw new Error('Start handler not initialized')
    return requestState.handleStart(request)
  },
  defaultStreamHandler: vi.fn(),
  getRequest: () => requestState.current,
}))
vi.mock('./sentry.ts', () => ({
  instrumentWeb: (handler: unknown) => handler,
  captureServerError: vi.fn(),
  sentryEnabled: () => false,
}))
vi.mock('../sentry.ts', () => ({
  captureServerError: vi.fn(),
}))
// 只替身依赖数据库或站外凭据的数据加载函数；路由本身的 head、组件渲染、响应头和网关逻辑全部走真代码
vi.mock('../../features/admin/gate.ts', () => ({ gateAdminRequest: (request: Request) => request }))
vi.mock('../../features/seo/origin.functions.ts', () => ({
  getSeoOrigin: async () => 'https://site.example',
  getAnalyticsSites: async () => ({ plausible: null, pvuv: null }),
}))
vi.mock('../../features/admin/settings-announcement.functions.ts', () => ({
  getAnnouncement: async () => '',
}))
vi.mock('../../features/marketing/pricing.functions.ts', () => ({
  getMarketingPricing: async () => ({ plans: [], prices: [] }),
}))
vi.mock('../../features/memes/queue-rule.functions.ts', () => ({
  getPublicFreeLaneRule: async () => undefined,
}))
vi.mock('../../features/admin/admin.functions.ts', async (original) => ({
  ...(await original<typeof import('../../features/admin/admin.functions.ts')>()),
  getAdminViewer: async () => ({
    user: { id: 'admin-1', name: 'Fixture admin', email: 'admin@site.example' },
    locale: 'en',
    stepUp: { required: false, verifiedUntil: null },
    counts: {},
    referenceTime: '2026-12-11T00:00:00Z',
  }),
}))
vi.mock('../../features/admin/step-up/step-up.functions.ts', async (original) => ({
  ...(await original<typeof import('../../features/admin/step-up/step-up.functions.ts')>()),
  getStepUpStatus: async () => ({ verified: true, verifiedUntil: '2099-01-01T00:00:00Z' }),
}))
vi.mock('../../features/settings/account.functions.ts', async (original) => ({
  ...(await original<typeof import('../../features/settings/account.functions.ts')>()),
  getAccount: async () => ({
    user: {
      id: 'user-1',
      name: 'Fixture user',
      email: 'user@site.example',
      emailVerified: true,
      locale: 'en',
      timezone: 'UTC',
    },
    locales: ['en'],
    hasPassword: true,
    signupBonusCredits: 0,
    twoFactorAvailable: false,
    supportEmail: 'support@site.example',
    deletionRefunds: { windowDays: 30, count: 0 },
  }),
}))
vi.mock('../../features/workspace/workspace.functions.ts', async (original) => ({
  ...(await original<typeof import('../../features/workspace/workspace.functions.ts')>()),
  getWorkspacePage: async ({ data }: { data: { slug: string } }) => ({
    user: { id: 'user-1', name: 'Fixture user', email: 'user@site.example', role: 'user' },
    workspace: {
      id: 'ws-1',
      slug: data.slug,
      name: 'Fixture space',
      isPersonal: true,
      role: 'owner',
    },
    workspaces: [{ id: 'ws-1', slug: data.slug, name: 'Fixture space', isPersonal: true }],
    credits: 0,
    plan: null,
  }),
}))
vi.mock('../../features/marketing/content.functions.ts', async (original) => ({
  ...(await original<typeof import('../../features/marketing/content.functions.ts')>()),
  getLegalPage: async ({ data }: { data: { locale: string; slug: string } }) => ({
    slug: data.slug,
    locale: data.locale,
    title: `Legal ${data.slug}`,
    description: `Legal ${data.slug} description`,
    updatedAt: '2026-12-01',
    html: '<p>Legal content</p>',
    translations: [data.locale],
    links: { breadcrumb: [{ label: 'Root', href: '/' }], sections: [] },
  }),
}))
vi.mock('../../features/auth/options.functions.ts', () => ({
  getAuthUiOptions: async () => ({
    emailPassword: true,
    emailOtp: false,
    magicLink: false,
    oauth: [],
    turnstileSiteKey: null,
    lastMethod: null,
  }),
}))
vi.mock('../../features/share-cards/page.functions.ts', () => ({
  getSharePage: async ({ data }: { data: { type: string; token: string } }) =>
    (await import('../../features/share-cards/page.server.ts')).loadSharePage(data),
}))
vi.mock('../../features/i18n/language-controls.tsx', () => ({ LanguageControls: () => null }))
vi.mock('../../features/theme/theme-toggle.tsx', () => ({ ThemeToggle: () => null }))

import { landingMemes } from '../../features/memes/config.ts'
import { memePath } from '../../features/memes/layout.ts'
import { NOINDEX_ROBOTS_TXT, NOINDEX_VALUE } from '../../features/seo/indexing.ts'
import { registerShareCard } from '../../features/share-cards/registry.ts'
import { attachWebRuntime } from '../../node/request-runtime.ts'
import { getRouter } from '../../router.tsx'
import nodeEntry from '../../server.node.ts'
import cloudflareEntry from '../../server.ts'
import type { WebRuntime } from '../runtime.ts'
import { templateConfig } from '../template-config.ts'

const SHARE_TYPE = 'prod-indexing-test'
const SHARE_TOKEN = 'AbCdEfGhIjKlMnOpQrStUv_-0123456789'

registerShareCard<{ title: string; description: string }>({
  type: SHARE_TYPE,
  version: 1,
  resolve: async (token) =>
    token === SHARE_TOKEN
      ? {
          workspaceId: 'ws-1',
          sharedAt: new Date('2026-12-01T00:00:00Z'),
          expiresAt: new Date('2099-01-01T00:00:00Z'),
          data: { title: 'Shared clip', description: 'Preview card' },
        }
      : null,
  digest: () => 'digest-1',
  render: () => createElement('div'),
  alt: (data) => data.title,
  page: (data) => ({ title: data.title, description: data.description, label: 'Card' }),
})

/** 走真实路由树渲染页面并执行路由声明的 server GET handler（如 /robots.txt、/s/$type/$token） */
async function renderThroughRealRouter(request: Request): Promise<Response> {
  requestState.current = request
  const url = new URL(request.url)
  const router = getRouter()
  router.update({
    history: createMemoryHistory({ initialEntries: [`${url.pathname}${url.search}`] }),
  })
  const matches = router.matchRoutes(url.pathname, {})
  const leaf = matches.at(-1)
  const leafRoute = leaf ? router.routesById[leaf.routeId] : undefined
  const renderHtml = async () => {
    await router.load()
    // 与 Start 处理器一致：路由加载得到重定向（如带末尾斜杠的地址）时直接返回 307 与 Location，不渲染页面
    const serverResult = (
      router as unknown as {
        _serverResult?: { type: string; redirect?: { options: { href?: string; status?: number } } }
      }
    )._serverResult
    if (serverResult?.type === 'redirect' && serverResult.redirect) {
      const { href, status } = serverResult.redirect.options
      return new Response(null, { status: status ?? 307, headers: { location: href ?? '/' } })
    }
    const broken = router.state.matches.find(
      (match) => match.status === 'error' || match.status === 'notFound',
    )
    if (broken) throw new Error(`Route ${url.pathname} rendered as ${broken.status}`)
    const html = `<!DOCTYPE html>${renderToStaticMarkup(createElement(RouterProvider, { router }))}`
    return new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })
  }
  const serverHandlers = (
    leafRoute?.options as
      | {
          server?: {
            handlers?: {
              GET?: (ctx: {
                request: Request
                params: Record<string, string>
                next: () => Promise<{ response: Response }>
              }) => Promise<Response | { response: Response }> | Response
            }
          }
        }
      | undefined
  )?.server?.handlers
  if (serverHandlers?.GET) {
    const result = await serverHandlers.GET({
      request,
      params: (leaf?.params ?? {}) as Record<string, string>,
      next: async () => ({ response: await renderHtml() }),
    })
    return result instanceof Response ? result : result.response
  }
  return renderHtml()
}

function cloudflareEnv(assetsFetch?: (request: Request) => Response | Promise<Response>) {
  const fn = () => undefined
  const okLimit = async () => ({ success: true })
  return {
    HYPERDRIVE: { connectionString: 'postgres://app:app@127.0.0.1:1/unused' },
    AI_MEDIA_WORKFLOW: { create: fn, get: fn },
    EMAIL_QUEUE: { send: async () => undefined },
    CACHE: { get: async () => null, put: async () => undefined, delete: async () => undefined },
    RL_AUTH: { limit: okLimit },
    RL_AI: { limit: okLimit },
    RL_ADMIN_MCP: { limit: okLimit },
    RL_SHARE_CARD: { limit: okLimit },
    ...(assetsFetch ? { ASSETS: { fetch: assetsFetch } } : {}),
    APP_URL: 'https://site.example',
    BETTER_AUTH_SECRET: 'x'.repeat(32),
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    TURNSTILE_SITE_KEY: 'turnstile-site-key',
    GOOGLE_CLIENT_ID: 'google-id',
    GOOGLE_CLIENT_SECRET: 'google-secret',
  } as unknown as Cloudflare.Env
}

function nodeRuntime(): WebRuntime {
  return {
    config: { APP_URL: 'https://site.example' },
    db: {} as WebRuntime['db'],
    cache: { get: async () => null, put: async () => undefined, delete: async () => undefined },
    rateLimiter: { limit: async () => ({ success: true }) },
    requestMeta: { requestId: 'node-req-1', clientIp: '203.0.113.10' },
    observability: { enabled: false, captureError: vi.fn() },
  } as unknown as WebRuntime
}

const cfCtx = { waitUntil: () => undefined } as unknown as ExecutionContext

async function fetchEntry(
  target: 'cloudflare' | 'node',
  path: string,
  assetsFetch?: (request: Request) => Response | Promise<Response>,
) {
  const request = new Request(`https://site.example${path}`, {
    headers: { accept: 'text/html' },
  })
  if (target === 'node') {
    attachWebRuntime(request, nodeRuntime())
    return nodeEntry.fetch(request)
  }
  return cloudflareEntry.fetch(
    request as Parameters<typeof cloudflareEntry.fetch>[0],
    cloudflareEnv(assetsFetch),
    cfCtx,
  )
}

/** 从真实 SSR HTML 中提取全部 <meta name="robots" ...> 的 content 值（不限属性顺序） */
function robotsMetaContents(html: string): string[] {
  const contents: string[] = []
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0]
    if (!/\bname=(?:"robots"|'robots')/i.test(tag)) continue
    const content = /\bcontent=(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    contents.push(content?.[1] ?? content?.[2] ?? '')
  }
  return contents
}

function deploy(env: string, indexing: string) {
  vi.stubGlobal('__DEPLOY_ENV__', env)
  vi.stubGlobal('__SEARCH_INDEXING__', indexing)
  vi.stubGlobal('__APP_VERSION__', '0.0.0-test')
  // Cloudflare Workers 的全局 Cache API（plugins/studio/src/worker/index.ts 与 shareCardCache 读取）
  vi.stubGlobal('caches', {
    default: {
      match: async () => undefined,
      put: async () => undefined,
      delete: async () => false,
    },
  })
}

const publicPaths = [
  '/',
  '/pricing',
  '/legal/privacy',
  '/legal/terms',
  '/legal/refund',
  '/report',
  ...landingMemes.map((meme) => memePath(meme.slug)),
]
const privatePaths = ['/app/me', '/account', '/admin']
const slashRedirects: [string, string][] = [
  ['/login/', '/login'],
  ['/login/?redirect=%2Fapp', '/login?redirect=%2Fapp'],
  ['/register/', '/register'],
  ['/forgot-password/', '/forgot-password'],
  ['/reset-password/', '/reset-password'],
  ['/verify-email/', '/verify-email'],
  ['/accept-invitation/', '/accept-invitation'],
]
const authPaths = [
  '/login',
  '/login?redirect=%2Fapp',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
]

beforeEach(() => {
  vi.unstubAllGlobals()
  requestState.handleStart = renderThroughRealRouter
})

afterEach(() => {
  vi.unstubAllGlobals()
  requestState.handleStart = null
})

describe.each(['cloudflare', 'node'] as const)(
  '正式站打开收录（%s 真实入口与真实路由）',
  (target) => {
    beforeEach(() => deploy('production', 'on'))

    it('公开页真实 HTML 不含 noindex，真实响应头不带 X-Robots-Tag', async () => {
      for (const path of publicPaths) {
        const response = await fetchEntry(target, path)
        expect(response.status, path).toBe(200)
        expect(response.headers.get('x-robots-tag'), path).toBeNull()
        const html = await response.text()
        expect(robotsMetaContents(html), path).toEqual([])
      }
    })

    it('私密区（/app、/account、/admin）真实 HTML 仍带 noindex, nofollow', async () => {
      for (const path of privatePaths) {
        const response = await fetchEntry(target, path)
        expect(response.status, path).toBe(200)
        const html = await response.text()
        expect(robotsMetaContents(html), path).toEqual([NOINDEX_VALUE])
      }
    })

    it('认证流程页（登录含 ?redirect=、注册、找回与重置密码、邮箱验证）真实 HTML 带 noindex, nofollow，且不进站点地图', async () => {
      const sitemap = await (await fetchEntry(target, '/sitemap.xml')).text()
      // 按 <loc> 解析出路径后精确比对，不误伤 /login-help 这类将来可收录的相近路径
      const sitemapPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
        (match) => new URL(match[1] as string).pathname,
      )
      expect(sitemapPaths.length).toBeGreaterThan(0)
      for (const path of [...authPaths.map((p) => p.split('?')[0] as string), '/accept-invitation'])
        expect(sitemapPaths, path).not.toContain(path)
      for (const path of authPaths) {
        const response = await fetchEntry(target, path)
        expect(response.status, path).toBe(200)
        expect(robotsMetaContents(await response.text()), path).toEqual([NOINDEX_VALUE])
      }
    })

    it('带末尾斜杠的认证地址：307 第一跳保留 Location 与查询参数，并带 X-Robots-Tag；最终页面也带 noindex', async () => {
      for (const [from, location] of slashRedirects) {
        const first = await fetchEntry(target, from)
        expect(first.status, from).toBe(307)
        expect(first.headers.get('location'), from).toBe(location)
        expect(first.headers.get('x-robots-tag'), from).toBe(NOINDEX_VALUE)
        const final = await fetchEntry(target, location)
        expect(final.headers.get('x-robots-tag'), location).toBe(NOINDEX_VALUE)
        if (!location.startsWith('/accept-invitation')) {
          expect(final.status, location).toBe(200)
          expect(robotsMetaContents(await final.text()), location).toEqual([NOINDEX_VALUE])
        }
      }
    })

    it('名字相近但不在认证列表里的路径不带 X-Robots-Tag', async () => {
      for (const path of ['/login-help', '/registered', '/pricing']) {
        const response = await fetchEntry(target, path)
        expect(response.headers.get('x-robots-tag'), path).toBeNull()
      }
    })

    it('分享页自带的 X-Robots-Tag: noindex 经真实入口后原样保留，HTML 仍带 noindex', async () => {
      const response = await fetchEntry(target, `/s/${SHARE_TYPE}/${SHARE_TOKEN}`)
      expect(response.status).toBe(200)
      expect(response.headers.get('x-robots-tag')).toBe('noindex')
      const html = await response.text()
      expect(robotsMetaContents(html)).toContain('noindex')
    })

    it('真实 /robots.txt 响应不禁止全站、禁止私密与接口路径，且不带 X-Robots-Tag', async () => {
      const response = await fetchEntry(target, '/robots.txt')
      expect(response.status).toBe(200)
      expect(response.headers.get('x-robots-tag')).toBeNull()
      const lines = (await response.text()).split('\n')
      expect(lines).not.toContain('Disallow: /')
      for (const path of ['/app', '/account', '/admin', '/api'])
        expect(lines).toContain(`Disallow: ${path}`)
      const studio = templateConfig.plugins.studio as { galleryEnabled?: boolean } | undefined
      expect(lines.filter((line) => line.startsWith('Sitemap: '))).toEqual([
        'Sitemap: https://site.example/sitemap.xml',
        // 画廊关闭时不列画廊站点地图
        ...(studio !== undefined && studio.galleryEnabled !== false
          ? ['Sitemap: https://site.example/sitemap-gallery.xml']
          : []),
      ])
    })
  },
)

describe('Cloudflare 预渲染静态资源路径', () => {
  const staticHtml =
    '<!DOCTYPE html><html lang="en"><head></head><body>Static fixture</body></html>'
  const assets = () =>
    new Response(staticHtml, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })

  it('正式站打开收录时静态公开页不带 X-Robots-Tag，未开启时带 noindex, nofollow', async () => {
    deploy('production', 'on')
    const open = await fetchEntry('cloudflare', '/', assets)
    expect(open.status).toBe(200)
    expect(open.headers.get('x-robots-tag')).toBeNull()
    expect(await open.text()).toBe(staticHtml)

    deploy('production', 'off')
    const closed = await fetchEntry('cloudflare', '/', assets)
    expect(closed.status).toBe(200)
    expect(closed.headers.get('x-robots-tag')).toBe(NOINDEX_VALUE)
    expect(await closed.text()).toBe(staticHtml)
  })
})

describe.each(['cloudflare', 'node'] as const)('其余环境仍全站禁收录（%s 真实入口）', (target) => {
  it.each([
    ['production', 'off'],
    ['staging', 'on'],
    ['development', 'on'],
  ])('%s、SEARCH_INDEXING=%s 时公开页、分享页与 /robots.txt 全部禁收录', async (env, value) => {
    deploy(env, value)
    const robots = await fetchEntry(target, '/robots.txt')
    expect(robots.status).toBe(200)
    expect(await robots.text()).toBe(NOINDEX_ROBOTS_TXT)
    expect(robots.headers.get('x-robots-tag')).toBe(NOINDEX_VALUE)

    for (const path of ['/', '/pricing', '/legal/terms']) {
      const response = await fetchEntry(target, path)
      expect(response.status, path).toBe(200)
      expect(response.headers.get('x-robots-tag'), path).toBe(NOINDEX_VALUE)
      expect(robotsMetaContents(await response.text()), path).toContain(NOINDEX_VALUE)
    }

    const share = await fetchEntry(target, `/s/${SHARE_TYPE}/${SHARE_TOKEN}`)
    expect(share.status).toBe(200)
    expect(share.headers.get('x-robots-tag')).toBe(NOINDEX_VALUE)
  })
})
