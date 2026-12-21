import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requestLogPath } from './indexnow-key.ts'

const KEY = 'fake0key0for0tests0123456789abcd'
const runtime = vi.hoisted(() => ({ key: undefined as string | undefined }))
vi.mock('../../server/runtime.ts', () => ({
  getWebRuntime: () => ({ config: { INDEXNOW_KEY: runtime.key } }),
}))

type Handler = (ctx: { request: Request; next: () => unknown }) => unknown
const NEXT = Symbol('next')

async function call(route: string, path: string, method = 'GET') {
  const { Route } = (await (route === 'key'
    ? import('../../routes/{$key}[.]txt.ts')
    : import('../../routes/indexnow[.]txt.ts'))) as unknown as {
    Route: { options: { server: { handlers: { GET: Handler } } } }
  }
  return Route.options.server.handlers.GET({
    request: new Request(`https://own.example${path}`, { method }),
    next: () => NEXT,
  })
}

beforeEach(() => {
  runtime.key = KEY
})

describe('IndexNow 密钥文件 /<密钥>.txt', () => {
  it('文件名等于密钥时返回纯文本密钥，与 /indexnow.txt 相同', async () => {
    for (const [route, path] of [
      ['key', `/${KEY}.txt`],
      ['legacy', '/indexnow.txt'],
    ] as const) {
      const response = (await call(route, path)) as Response
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
      expect(response.headers.get('cache-control')).toBe('public, max-age=300')
      expect(await response.text()).toBe(KEY)
    }
  })

  it('HEAD 与 GET 用同一处理（框架对 HEAD 回落到 GET 并去掉正文）', async () => {
    expect(((await call('key', `/${KEY}.txt`, 'HEAD')) as Response).status).toBe(200)
  })

  it('密钥前后有空白时按去掉空白后的值匹配', async () => {
    runtime.key = `  ${KEY}\n`
    expect(await ((await call('key', `/${KEY}.txt`)) as Response).text()).toBe(KEY)
  })

  it('不是当前密钥、大小写或编码变体、带语言前缀：交给站点的 404 页', async () => {
    const encoded = `/%${KEY.charCodeAt(0).toString(16)}${KEY.slice(1)}.txt`
    for (const path of [
      '/0123abcd.txt',
      `/${KEY.toUpperCase()}.txt`,
      encoded,
      `/ko/${KEY}.txt`,
      `/${KEY}.txt/`,
    ])
      expect(await call('key', path), path).toBe(NEXT)
  })

  it('未配置密钥：任何文件名都交给 404 页，/indexnow.txt 返回 404', async () => {
    for (const key of [undefined, '', '   ']) {
      runtime.key = key
      expect(await call('key', `/${KEY}.txt`)).toBe(NEXT)
      expect(await call('key', '/.txt')).toBe(NEXT)
      expect(((await call('legacy', '/indexnow.txt')) as Response).status).toBe(404)
    }
  })
})

describe('路由匹配顺序', () => {
  // 与路由文件相同的路径，验证框架的排序：固定地址优先于 /{$key}.txt，后者优先于梗落地页 /$memeSlug
  const paths = [
    '/$memeSlug',
    '/{$key}.txt',
    '/robots.txt',
    '/llms.txt',
    '/indexnow.txt',
    '/sitemap.xml',
  ]
  const root = createRootRoute()
  const router = createRouter({
    routeTree: root.addChildren(
      paths.map((path) => createRoute({ getParentRoute: () => root, path })),
    ),
    history: createMemoryHistory(),
  })
  // 与 TanStack Start 服务端处理相同的取法：[匹配链, 参数, 命中的路由]
  const matched = (pathname: string) => {
    const [, , found] = router.getMatchedRoutes(pathname) as unknown as [
      unknown,
      unknown,
      { options: { path?: string } } | undefined,
    ]
    return found?.options.path
  }

  it('固定的 .txt / .xml 地址不被抢占', () => {
    for (const path of ['/robots.txt', '/llms.txt', '/indexnow.txt', '/sitemap.xml'])
      expect(matched(path)).toBe(path)
  })

  it('其他 .txt 地址进入密钥文件路由，不带 .txt 的仍是梗落地页', () => {
    expect(matched(`/${KEY}.txt`)).toBe('/{$key}.txt')
    expect(matched('/0123abcd.txt')).toBe('/{$key}.txt')
    expect(matched('/some-meme')).toBe('/$memeSlug')
  })
})

describe('请求日志路径', () => {
  it('会进入密钥文件路由的 .txt 地址只记路由模板，不写实际文件名', () => {
    for (const path of [
      `/${KEY}.txt`,
      `/${KEY}.txt/`,
      `/ko/${KEY}.txt`,
      '/0123abcd.txt',
      `/${KEY.toUpperCase()}.txt`,
      '/%66ake.txt',
      `/${KEY}.TXT`,
      `/${KEY}.Txt/`,
      `/%${KEY.charCodeAt(0).toString(16)}${KEY.slice(1)}.txt`,
      `/${KEY}%2etxt`,
      `/${KEY}.%74xt`,
      `/ko/${KEY.toUpperCase()}.TXT`,
    ])
      expect(requestLogPath(path), path).toBe('/{key}.txt')
  })

  it('固定的 .txt 地址与其他路径原样记录', () => {
    for (const path of [
      '/robots.txt',
      '/llms.txt',
      '/indexnow.txt',
      '/ROBOTS.TXT',
      '/ko/llms.txt',
      '/',
      '/pricing',
      '/sitemap.xml',
      '/blog/post',
    ])
      expect(requestLogPath(path)).toBe(path)
  })
})
