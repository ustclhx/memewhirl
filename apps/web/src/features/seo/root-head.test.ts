import { describe, expect, it, onTestFinished, vi } from 'vitest'

vi.mock('./origin.functions.ts', () => ({ getSeoOrigin: vi.fn() }))
vi.mock('../admin/settings-announcement.functions.ts', () => ({ getAnnouncement: vi.fn() }))

vi.mock('../app-shell/impersonation-banner.tsx', () => ({ ImpersonationBanner: () => null }))
vi.mock('../app-shell/announcement-banner.tsx', () => ({ AnnouncementBanner: () => null }))
vi.mock('../i18n/language-controls.tsx', () => ({ LanguageControls: () => null }))

import { Route } from '../../routes/__root.tsx'

describe('根布局页面 head', () => {
  it('整站不收录（未经构建的测试即如此）时所有页面都输出 noindex', async () => {
    const head = Route.options.head
    if (!head) throw new Error('Root head is missing')
    for (const pathname of ['/', '/ai-dance-generator', '/pricing', '/app']) {
      const result = await head({ matches: [{ pathname }] } as Parameters<typeof head>[0])
      const robots = result?.meta?.find((meta) => meta && 'name' in meta && meta.name === 'robots')
      expect(robots?.content, pathname).toBe('noindex, nofollow')
    }
  })

  it('生产允许收录时：应用、账号与后台页面输出 noindex，公开营销和内容页面可索引', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'production')
    vi.stubGlobal('__SEARCH_INDEXING__', 'on')
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const head = Route.options.head
    if (!head) throw new Error('Root head is missing')
    for (const pathname of [
      '/app',
      '/app/personal/chat',
      '/account',
      '/admin',
      '/',
      '/blog/welcome',
      '/legal/terms',
      '/docs/content',
    ]) {
      const result = await head({ matches: [{ pathname }] } as Parameters<typeof head>[0])
      const robots = result?.meta?.find((meta) => meta && 'name' in meta && meta.name === 'robots')
      const isPrivate = ['/app', '/account', '/admin'].some((prefix) => pathname.startsWith(prefix))
      expect(robots?.content, pathname).toBe(isPrivate ? 'noindex, nofollow' : undefined)
    }
  })

  it('生产允许收录时：六个认证流程页（含语言前缀、末尾斜杠）输出 noindex，名字相近的公开页不受影响', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'production')
    vi.stubGlobal('__SEARCH_INDEXING__', 'on')
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const head = Route.options.head
    if (!head) throw new Error('Root head is missing')
    const robotsOf = async (pathname: string) => {
      const result = await head({ matches: [{ pathname }] } as Parameters<typeof head>[0])
      return result?.meta?.find((meta) => meta && 'name' in meta && meta.name === 'robots')?.content
    }
    for (const base of [
      '/login',
      '/register',
      '/forgot-password',
      '/reset-password',
      '/verify-email',
      '/accept-invitation',
    ]) {
      for (const pathname of [base, `${base}/`, `/zh${base}`]) {
        expect(await robotsOf(pathname), pathname).toBe('noindex, nofollow')
      }
    }
    expect(await robotsOf('/login-help')).toBeUndefined()
  })
})
