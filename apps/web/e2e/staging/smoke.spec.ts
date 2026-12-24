import { randomUUID } from 'node:crypto'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { STATIC_FILES } from '../../src/server/static-files.ts'
import { expectStaticFileCaching } from '../static-cache.ts'

/**
 * 认证页 fieldset 在 hydration 前保持 disabled。发布刚生效时曾两次出现 30 秒内未 hydration
 * （2026-10-14/15 的 staging 发布），且没有 trace 可查；导航前开始记录页面错误与失败的同源请求，
 * 首次超时打 warning 后刷新重试一次。真实 hydration 缺陷刷新后仍会失败，不会被掩盖。
 */
function collectProblems(page: Page): string[] {
  const problems: string[] = []
  const origin = new URL(process.env.STAGING_URL ?? 'http://localhost').origin
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`)
  })
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(origin))
      problems.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`)
  })
  page.on('response', (response) => {
    if (response.url().startsWith(origin) && response.status() >= 400)
      problems.push(`response ${response.status()}: ${response.url()}`)
  })
  return problems
}

async function waitHydrated(page: Page, field: Locator, problems: string[]) {
  for (const attempt of [1, 2]) {
    try {
      await expect(field).toBeEnabled({ timeout: 15_000 })
      return
    } catch (error) {
      const detail = problems.join('\n') || '(no page errors or failed same-origin requests)'
      if (attempt === 2)
        throw new Error(`Register page never hydrated:\n${detail}`, { cause: error })
      // GitHub Actions 注解：重试通过时仍能在 run 摘要中看到这次未 hydration
      console.log(
        `::warning::Register page not hydrated after 15s, reloading once:%0A${detail.replaceAll('\n', '%0A')}`,
      )
      problems.length = 0
      await page.reload()
    }
  }
}

test('首页渲染', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('section#steps')).toBeVisible()
})

test('定价页渲染', async ({ page }) => {
  const response = await page.goto('/pricing')
  expect(response?.status()).toBe(200)
  // 首屏标题随套餐分组变化（订阅与积分包 / 只有订阅 / 只有积分包），只断言 h1 存在
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('存在的脚本缓存一年，不存在的脚本 404 且不缓存', async ({ request }) => {
  test.setTimeout(120_000)
  await expectStaticFileCaching(request)
})

// 本项目公开预发用真实 Turnstile 站点（只允许 staging.memewhirl.com），无头浏览器过不了挑战：
// 发布冒烟只检查注册页可用、人机验证脚本真的加载并渲染了组件；真实注册到个人空间与注销在合并后人工验证，
// 自动注册放在隔离测试环境（auth-oauth-pending、auth-email 等集成测试）。
test('注册页可用，人机验证加载并渲染', async ({ page }) => {
  const problems = collectProblems(page)
  const failedScripts: string[] = []
  // 只看人机验证脚本本身（/turnstile/v0/api.js）：挑战平台内部的子请求偶发失败或被取消属于外部服务，
  // 组件照常渲染，不应让部署标红（12-06 预发 45cf7eb 首次部署即因此误报）
  page.on('requestfailed', (request) => {
    const url = new URL(request.url())
    if (url.hostname === 'challenges.cloudflare.com' && url.pathname.startsWith('/turnstile/'))
      failedScripts.push(`${url.origin}${url.pathname}`)
  })
  const response = await page.goto('/register')
  expect(response?.status()).toBe(200)
  const form = page.getByRole('form', { name: 'Create an account' })
  await waitHydrated(page, form.getByLabel('Email'), problems)
  await expect(form.getByRole('button', { name: 'Create account' })).toBeVisible()
  // 脚本加载失败时 window.turnstile 不存在，这里会超时失败
  await page.waitForFunction(
    () => typeof (window as unknown as { turnstile?: unknown }).turnstile === 'object',
    undefined,
    { timeout: 20_000 },
  )
  // 组件已渲染：容器里有 Turnstile 插入的内容
  await expect
    .poll(() => page.getByTestId('turnstile').evaluate((el) => el.childElementCount), {
      timeout: 20_000,
    })
    .toBeGreaterThan(0)
  expect(failedScripts).toEqual([])
})

test('登录页有邮箱入口，谷歌凭据待建时没有谷歌入口', async ({ page }) => {
  const problems = collectProblems(page)
  const response = await page.goto('/login')
  expect(response?.status()).toBe(200)
  await waitHydrated(page, page.getByLabel('Email').first(), problems)
  await expect(page.getByLabel('Email').first()).toBeVisible()
  await expect(page.getByText('Continue with Google')).toHaveCount(0)
})

// 预发永远不收录（features/seo/indexing.ts）：robots.txt 禁止全站，页面和登记的静态文件（目录查其 404，单个文件查文件本身）都带 noindex。
test('预发不收录：robots.txt 禁止全站，页面与静态文件都带 noindex 响应头', async ({ request }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.status()).toBe(200)
  expect(await robots.text()).toBe('User-agent: *\nDisallow: /\n')
  const paths = ['/', ...STATIC_FILES.map((path) => path.replace('*', '__smoke_missing'))]
  for (const path of paths) {
    const response = await request.get(path, { maxRedirects: 0 })
    expect(response.headers()['x-robots-tag'], path).toContain('noindex')
  }
})
