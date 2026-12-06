import { describe, expect, it } from 'vitest'
import { withSecurityHeaders } from '../../security-headers.ts'
import { NOINDEX_ROBOTS_TXT, searchIndexingAllowed } from './indexing.ts'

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

  it('不收录时 robots.txt 禁止全站抓取且不给站点地图', () => {
    expect(NOINDEX_ROBOTS_TXT).toBe('User-agent: *\nDisallow: /\n')
    expect(NOINDEX_ROBOTS_TXT).not.toMatch(/Sitemap:/)
  })

  it('不收录时每个响应带 X-Robots-Tag 并覆盖上游的值；允许收录时不加', () => {
    const blocked = withSecurityHeaders({ 'X-Robots-Tag': 'all' }, { https: true, noindex: true })
    expect(blocked.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(withSecurityHeaders({}, { https: true, noindex: false }).has('X-Robots-Tag')).toBe(false)
  })
})
