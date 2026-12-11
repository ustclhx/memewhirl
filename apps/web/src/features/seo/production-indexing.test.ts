// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./origin.functions.ts', () => ({ getSafeImpersonation: vi.fn(), getSeoOrigin: vi.fn() }))
vi.mock('../admin/settings-announcement.functions.ts', () => ({ getAnnouncement: vi.fn() }))
vi.mock('../app-shell/impersonation-banner.tsx', () => ({ ImpersonationBanner: () => null }))
vi.mock('../app-shell/announcement-banner.tsx', () => ({ AnnouncementBanner: () => null }))
vi.mock('../i18n/language-controls.tsx', () => ({ LanguageControls: () => null }))
vi.mock('../../server/runtime.ts', async (original) => ({
  ...(await original<typeof import('../../server/runtime.ts')>()),
  getWebRuntime: () => ({ config: { APP_URL: 'https://site.example' } }),
}))

import { Route as RootRoute } from '../../routes/__root.tsx'
import { Route as RobotsRoute } from '../../routes/robots[.]txt.ts'
import { withSecurityHeaders } from '../../security-headers.ts'
import { templateConfig } from '../../server/template-config.ts'
import { NOINDEX_ROBOTS_TXT, searchIndexingAllowed } from './indexing.ts'
import { localizedPath, pageHead, type SeoPage } from './metadata.ts'
import { publicPages } from './pages.ts'

// 正式站打开收录时的规则。端到端跑在本地服务器上，整站不收录（e2e/seo.spec.ts 只核对那一半）；
// 这里用构建时写死的两个值模拟部署环境，走真实的根布局 head、公开页清单和 robots.txt 路由。
const legal = ['privacy', 'terms', 'refund'].map((slug) => ({
  slug,
  locale: templateConfig.i18n.defaultLocale,
  title: slug,
  description: slug,
}))
const pages = publicPages({ posts: [], legal, docs: [], guides: [] })

function deploy(env: string, indexing: string) {
  vi.stubGlobal('__DEPLOY_ENV__', env)
  vi.stubGlobal('__SEARCH_INDEXING__', indexing)
}

async function robotsMeta(pathname: string, page?: SeoPage) {
  const head = RootRoute.options.head
  if (!head) throw new Error('Root head is missing')
  const root = await head({ matches: [{ pathname }] } as Parameters<typeof head>[0])
  const meta = [...(root?.meta ?? []), ...(page ? pageHead(page, 'https://site.example').meta : [])]
  return meta.flatMap((item) =>
    item && 'name' in item && item.name === 'robots' ? [item.content] : [],
  )
}

async function robotsTxt() {
  const handlers = RobotsRoute.options.server?.handlers as { GET: () => Response }
  return handlers.GET().text()
}

beforeEach(() => {
  vi.unstubAllGlobals()
})

describe('正式站打开收录', () => {
  beforeEach(() => deploy('production', 'on'))

  it('公开页清单里的每一页都不带 noindex，应用区、账号与后台仍带', async () => {
    const paths = pages.map((page) => page.path)
    expect(paths).toEqual(expect.arrayContaining(['/', '/pricing', '/legal/terms']))
    for (const page of pages)
      expect(await robotsMeta(localizedPath(page.path, page.locale), page), page.path).toEqual([])
    for (const path of ['/app', '/app/me/billing', '/account', '/admin', '/admin/users'])
      expect(await robotsMeta(path), path).toEqual(['noindex, nofollow'])
  })

  it('响应头不加 X-Robots-Tag，分享页等自带的 noindex 原样保留', () => {
    const options = { https: true, noindex: !searchIndexingAllowed() }
    expect(withSecurityHeaders({}, options).has('X-Robots-Tag')).toBe(false)
    expect(withSecurityHeaders({ 'x-robots-tag': 'noindex' }, options).get('X-Robots-Tag')).toBe(
      'noindex',
    )
  })

  it('robots.txt 不禁止全站，禁止应用区、账号、后台与接口，并列出站点地图', async () => {
    const lines = (await robotsTxt()).split('\n')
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
})

describe('其余环境', () => {
  it.each([
    ['production', 'off'],
    ['staging', 'on'],
    ['development', 'on'],
  ])('%s、SEARCH_INDEXING=%s 时 robots.txt 禁止全站，公开页带 noindex', async (env, value) => {
    deploy(env, value)
    expect(await robotsTxt()).toBe(NOINDEX_ROBOTS_TXT)
    for (const page of pages)
      expect(await robotsMeta(localizedPath(page.path, page.locale), page), page.path).toEqual([
        'noindex, nofollow',
      ])
  })
})
