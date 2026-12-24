import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import templateConfig from '../../../template.config.ts'
import {
  fixtureDb,
  gotoPricingReady,
  hydrated,
  message,
  register,
  simulateClientIp,
} from './fixtures.ts'
import { localePath, otherLocales } from './locales.ts'
import { stubTurnstile } from './turnstile.ts'

test('公开页面 head 不加载 PostHog，Cloudflare 统计按配置只有一个，保留首屏主题脚本', async ({
  page,
}) => {
  const beacons = templateConfig.analytics.cloudflareToken ? 1 : 0
  const analyticsRequests: string[] = []
  page.on('request', (request) => {
    if (/posthog/.test(request.url())) analyticsRequests.push(request.url())
  })
  // 带前缀的地址只取实际启用的语言（关多语言时其他前缀返回 404）
  const prefixed = otherLocales.slice(0, 1).map((locale) => localePath(locale, '/pricing'))
  for (const pathname of ['/', '/pricing', ...prefixed, '/legal/privacy']) {
    const response = await page.goto(pathname)
    expect(response?.status()).toBe(200)
    await expect(page.locator('head script[src*="posthog"]')).toHaveCount(0)
    await expect(
      page.locator('head script[src*="beacon"], head script[data-cf-beacon]'),
    ).toHaveCount(beacons)
    expect(await page.locator('head').innerHTML()).not.toMatch(/posthog/i)
    expect(await page.locator('head').innerHTML()).toContain('prefers-color-scheme')
  }
  expect(analyticsRequests).toEqual([])
})

test('首触 Cookie 只写一次，注册后绑定到用户，账号归因可查', async ({ page, context }) => {
  const sql = fixtureDb()
  const email = `attribution-${randomUUID()}@example.com`
  try {
    await page.goto('/pricing?utm_source=chatgpt&utm_medium=geo&token=secret')
    // 首触 Cookie 由水合后的客户端写入（features/analytics/track.ts）
    await hydrated(page)
    await expect
      .poll(async () => (await context.cookies()).some((cookie) => cookie.name === 'memewhirl_ft'))
      .toBe(true)
    const first = (await context.cookies()).find((cookie) => cookie.name === 'memewhirl_ft')?.value
    expect(first).not.toContain('secret')
    await page.goto('/?utm_source=other')
    expect((await context.cookies()).find((cookie) => cookie.name === 'memewhirl_ft')?.value).toBe(
      first,
    )
    await simulateClientIp(page)
    await stubTurnstile(page)
    await register(page, email)
    const [row] = await sql`
      select a.source, a.medium, a.landing_path from user_attribution a
      join "user" u on u.id = a.user_id where u.email = ${email}`
    expect(row).toEqual({ source: 'chatgpt', medium: 'geo', landing_path: '/pricing' })
  } finally {
    await sql.end()
  }
})

test('未配置 Plausible 时公开页没有分析脚本，站点资源可用', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('script[data-domain]')).toHaveCount(0)
  // 浏览器图标有意给两份：ico 兜底、svg 供支持矢量图标的浏览器（__root.tsx）；各输出一次且都能取到
  const icons = await page.locator('link[rel="icon"]').evaluateAll((links) =>
    links.map((link) => ({
      href: link.getAttribute('href'),
      sizes: link.getAttribute('sizes'),
      type: link.getAttribute('type'),
    })),
  )
  expect(icons).toEqual([
    { href: '/favicon.ico', sizes: 'any', type: null },
    { href: '/icon.svg', sizes: null, type: 'image/svg+xml' },
  ])
  for (const { href } of icons) {
    const icon = await request.get(href ?? '')
    expect(icon.status(), href ?? '').toBe(200)
    expect(icon.headers()['content-type'], href ?? '').toMatch(/^image\//)
  }
  const llms = await request.get('/llms.txt')
  expect(llms.status()).toBe(200)
  expect(await llms.text()).toContain('## Pages')
  expect((await request.get('/indexnow.txt')).status()).toBe(404)
})

test('答案页结论置顶并输出 FAQ 结构化数据，进入站点地图', async ({ page, request }) => {
  // 指南页关闭时 /guides 路由 404，答案页不存在。
  test.skip(!templateConfig.features.guides, 'features.guides 已关闭')
  const response = await request.get('/guides/is-it-free')
  expect(response.status()).toBe(200)
  const html = await response.text()
  expect(html).toContain('FAQPage')
  await page.goto('/guides/is-it-free')
  const summary = page.getByTestId('answer-summary')
  await expect(summary).toBeVisible()
  const answerFirst = await page.evaluate(() => {
    const answer = document.querySelector('[data-testid="answer-summary"]')
    const faq = document.querySelector('article h2')
    return Boolean(
      answer && faq && answer.compareDocumentPosition(faq) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })
  expect(answerFirst).toBe(true)
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/guides/is-it-free</loc>')
})

test('定价页有站点导航，购买积分包未登录经登录页并带回所选包；首页有注册与生成入口；404 有回导航', async ({
  page,
}) => {
  await gotoPricingReady(page, '/pricing', [100])
  // 页头有两份导航：桌面宽度显示主导航，手机菜单里的那份收起
  const header = page.getByRole('banner')
  await expect(header.locator('nav:visible')).toHaveCount(1)
  await expect(
    header.getByRole('navigation', { name: message('marketing_nav_label'), exact: true }),
  ).toBeVisible()
  await expect(page.locator('footer')).toBeVisible()
  // 本站只卖积分包；价格目录由 catalog-setup.ts 写入，购买链接水合后才可点
  await hydrated(page)
  const buy = page.locator('main a[href="/app?pack=credits_100"]')
  await expect(buy).toHaveText(message('pricing_page_buy'))
  await buy.click()
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/login' && url.searchParams.get('redirect') === '/app?pack=credits_100',
  )
  await page.goto('/')
  // 首页主按钮直接进生成页（不登录也能看），注册入口是页头的赠送积分标签
  await expect(
    page.locator('main').getByRole('link', { name: message('memes_hero_cta'), exact: true }),
  ).toHaveAttribute('href', '/create')
  await expect(page.locator('header a[href="/register"]')).toBeVisible()
  const missing = await page.goto('/no-such-page')
  expect(missing?.status()).toBe(404)
  await expect(
    page.getByRole('link', { name: message('marketing_not_found_home') }),
  ).toHaveAttribute('href', '/')
})
