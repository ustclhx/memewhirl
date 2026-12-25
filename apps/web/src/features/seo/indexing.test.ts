import { buildDeployEnv, isProductionBuild } from '@memewhirl/config'
import { describe, expect, it } from 'vitest'
import { staticHeaders } from '../../../scripts/static-headers.ts'
import { buildWranglerVar } from '../../../scripts/wrangler-vars.ts'
import { withSecurityHeaders } from '../../security-headers.ts'
import { STATIC_FILES } from '../../server/static-files.ts'
import {
  NOINDEX_ROBOTS_TXT,
  NOINDEX_VALUE,
  noindexRobotsResponse,
  searchIndexingAllowed,
} from './indexing.ts'
import { privateMeta } from './metadata.ts'

describe('整站收录开关', () => {
  it('只有生产构建且明确为 on 时允许收录', () => {
    expect(searchIndexingAllowed('on', 'production')).toBe(true)
    expect(searchIndexingAllowed(' on ', 'production')).toBe(true)
    for (const value of [undefined, '', 'off', 'true', 'ON'])
      expect(searchIndexingAllowed(value, 'production'), String(value)).toBe(false)
    // 预发、本地、未经构建的测试：即使误设 on 也不收录
    for (const env of ['staging', 'development', 'unbuilt'])
      expect(searchIndexingAllowed('on', env), env).toBe(false)
  })

  it('部署环境的判断与 @memewhirl/config 一致（未经构建时都视为非生产）', () => {
    expect(isProductionBuild(buildDeployEnv())).toBe(false)
    expect(searchIndexingAllowed()).toBe(false)
  })

  it('构建时从 wrangler.jsonc 读取所选环境的开关（固定配置样本，不依赖仓库当前取值）', () => {
    const sample = (production: string | undefined, staging?: string) =>
      JSON.stringify({
        env: {
          production: { vars: production === undefined ? {} : { SEARCH_INDEXING: production } },
          staging: { vars: staging === undefined ? {} : { SEARCH_INDEXING: staging } },
        },
      })
    const buildSearchIndexing = (deployEnv: string | undefined, config?: string) =>
      buildWranglerVar('SEARCH_INDEXING', deployEnv, config)
    // 生产 off：读出 off，不允许收录
    expect(buildSearchIndexing('production', sample('off'))).toBe('off')
    expect(
      searchIndexingAllowed(buildSearchIndexing('production', sample('off')), 'production'),
    ).toBe(false)
    // 生产 on：允许收录
    expect(buildSearchIndexing('production', sample('on'))).toBe('on')
    expect(
      searchIndexingAllowed(buildSearchIndexing('production', sample('on')), 'production'),
    ).toBe(true)
    // 缺省：空串，不允许
    expect(buildSearchIndexing('production', sample(undefined))).toBe('')
    expect(buildSearchIndexing(undefined, sample('on'))).toBe('')
    // 预发误设 on：读得出来，但非生产构建一律不允许
    expect(buildSearchIndexing('staging', sample('off', 'on'))).toBe('on')
    expect(
      searchIndexingAllowed(buildSearchIndexing('staging', sample('off', 'on')), 'staging'),
    ).toBe(false)
    // 仓库当前配置能被读出（取值由负责人决定，不在测试里写死）
    expect(['on', 'off', '']).toContain(buildSearchIndexing('production'))
  })

  it('不收录时 robots.txt 禁止全站抓取且不给站点地图', () => {
    expect(NOINDEX_ROBOTS_TXT).toBe('User-agent: *\nDisallow: /\n')
    expect(NOINDEX_ROBOTS_TXT).not.toMatch(/Sitemap:/)
  })

  it('不收录时 GET/HEAD /robots.txt 由入口直接返回固定内容（先于环境校验），其他请求交给路由', async () => {
    const get = noindexRobotsResponse(new Request('https://memewhirl.com/robots.txt'))
    expect(get?.status).toBe(200)
    expect(await get?.text()).toBe(NOINDEX_ROBOTS_TXT)
    const head = noindexRobotsResponse(
      new Request('https://memewhirl.com/robots.txt', { method: 'HEAD' }),
    )
    expect(head?.status).toBe(200)
    expect(
      noindexRobotsResponse(new Request('https://memewhirl.com/robots.txt', { method: 'POST' })),
    ).toBeNull()
    expect(noindexRobotsResponse(new Request('https://memewhirl.com/sitemap.xml'))).toBeNull()
  })

  it('不收录时每个响应带 X-Robots-Tag 并覆盖上游的值；允许收录时不加', () => {
    const blocked = withSecurityHeaders({ 'X-Robots-Tag': 'all' }, { https: true, noindex: true })
    expect(blocked.get('X-Robots-Tag')).toBe(NOINDEX_VALUE)
    expect(withSecurityHeaders({}, { https: true, noindex: false }).has('X-Robots-Tag')).toBe(false)
  })

  it('页面 robots meta：不收录时公开页也写 noindex；收录时只有私密区域写', () => {
    const robots = (path: string, indexing: boolean) => privateMeta(path, indexing)[0]?.content
    expect(robots('/', false)).toBe(NOINDEX_VALUE)
    expect(robots('/ai-dance-generator', false)).toBe(NOINDEX_VALUE)
    expect(robots('/', true)).toBeUndefined()
    expect(robots('/ai-dance-generator', true)).toBeUndefined()
    expect(robots('/app', true)).toBe(NOINDEX_VALUE)
    expect(robots('/admin', true)).toBe(NOINDEX_VALUE)
  })

  it('构建静态资源的 _headers：不收录时登记的静态文件都带 noindex, nofollow；收录时只保留分享图和字体原有的 noindex', () => {
    const closed = staticHeaders(false)
    expect(closed).toMatch(/^\/assets\/\*\n(?: {2}[^\n]+\n)*? {2}X-Robots-Tag: noindex, nofollow$/m)
    expect(closed.match(/X-Robots-Tag: noindex, nofollow/g)).toHaveLength(STATIC_FILES.length)
    const open = staticHeaders(true)
    expect(open).not.toMatch(/X-Robots-Tag: noindex, nofollow/)
    expect(open.match(/X-Robots-Tag: noindex\n/g)).toHaveLength(2)
    // 模板的缓存头（public/_headers）在两种模式下都保留
    for (const headers of [closed, open]) {
      expect(headers).toMatch(
        /\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/,
      )
      expect(headers).toMatch(/\/og\/\*\n {2}Cache-Control: public, max-age=86400/)
      expect(headers).toMatch(
        /\/fonts\/share-card\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/,
      )
    }
  })
})
