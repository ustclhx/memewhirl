import { describe, expect, it } from 'vitest'
import { KLING_COST_PATH } from '../kling-cost/seo.ts'
import { landingMemes } from '../memes/config.ts'
import { memePath } from '../memes/layout.ts'
import { OBSESSION_PATH } from '../obsession/seo.ts'
import { isPrerenderedPath, PRERENDERED_PROJECT_PATHS, prerenderEntryPages } from './prerender.ts'

const locales = ['en', 'zh']

describe('预渲染范围（tasks.md 3.1、3.3）', () => {
  it('首页、博客、法律页与文档在各语言下都预渲染', () => {
    for (const path of ['/', '/zh', '/zh/', '/blog', '/blog/welcome', '/zh/blog/tags/guide']) {
      expect(isPrerenderedPath(path, locales), path).toBe(true)
    }
    for (const path of ['/legal/refund', '/zh/legal/privacy', '/docs', '/zh/docs/configuration']) {
      expect(isPrerenderedPath(path, locales), path).toBe(true)
    }
  })

  it('依赖数据库或会话的页面不预渲染', () => {
    for (const path of ['/pricing', '/zh/pricing', '/login', '/app', '/blogger', '/fr/blog']) {
      expect(isPrerenderedPath(path, locales), path).toBe(false)
    }
  })

  it('项目预渲染页恰好是有落地页的梗、投诉页、滑块动画页与 Kling 成本页，预置动作不产生地址', () => {
    expect([...PRERENDERED_PROJECT_PATHS].sort()).toEqual(
      [
        ...landingMemes.map((meme) => memePath(meme.slug)),
        '/report',
        OBSESSION_PATH,
        KLING_COST_PATH,
      ].sort(),
    )
    for (const path of PRERENDERED_PROJECT_PATHS) expect(path).toMatch(/^\/[a-z0-9-]+$/)
  })

  it('入口为各语言首页：默认语言无前缀', () => {
    expect(prerenderEntryPages(locales, 'en')).toEqual([{ path: '/' }, { path: '/zh' }])
  })
})
