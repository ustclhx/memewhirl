import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { login, register, simulateClientIp } from './fixtures.ts'
import { setSmokePriceActive } from './smoke-setup.ts'
import { stubTurnstile } from './turnstile.ts'

test('register, sign out/in, and buy a credit pack through the local provider', async ({
  page,
  context,
  baseURL,
}) => {
  const externalRequests: string[] = []
  // 后注册的 route 先执行：stubTurnstile 处理测试脚本，其余外部请求立即阻止。
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(baseURL ?? '').origin) return route.continue()
    externalRequests.push(url.origin)
    await route.abort()
  })
  await stubTurnstile(page)
  await simulateClientIp(page)
  const email = `ci-smoke-${randomUUID()}@example.com`
  await register(page, email)
  await expect(page.getByTestId('current-user')).toContainText(email)
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()

  const signedOut = await context.request.post('/api/auth/sign-out', {
    headers: { origin: baseURL ?? '' },
    data: {},
  })
  expect(signedOut.ok()).toBe(true)
  await page.goto('/pricing')
  const buy = page.getByRole('link', { name: 'Buy CI smoke credits', exact: true })
  await expect(buy).toHaveAttribute('href', '/app?pack=ci-smoke-credit-pack')
  await buy.click()
  await expect(page).toHaveURL(/\/login\?/)
  expect(new URL(page.url()).searchParams.get('redirect')).toBe('/app?pack=ci-smoke-credit-pack')
  await login(page, email, page.url())
  await expect(page).toHaveURL(/\/billing-return\?/, { timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Simulate payment' })).toBeVisible()
  await expect(page.getByText('$10.00', { exact: true })).toBeVisible()
  await setSmokePriceActive(false)
  try {
    await page.getByRole('button', { name: 'Simulate payment' }).click()
    await expect(page.getByRole('alert')).toContainText(
      'This credit pack or price is no longer available',
    )
  } finally {
    await setSmokePriceActive(true)
  }
  await page.getByRole('button', { name: 'Simulate payment' }).click()
  await expect(page.getByText('Available credits: 100', { exact: false })).toBeVisible()

  await page.goto('/pricing')
  await buy.click()
  await expect(page).toHaveURL(/\/billing-return\?/, { timeout: 20_000 })
  await expect(page.getByText('$10.00', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Cancel', exact: true }).click()
  await expect(page.getByText('Available credits: 100', { exact: false })).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  // 收藏或刷新积分包链接只显示该包；只有新的购买点击可以再创建订单。
  await page.goto('/app?pack=ci-smoke-credit-pack')
  await expect(
    page.getByRole('button', { name: 'Buy CI smoke credits', exact: true }),
  ).toBeEnabled()
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Buy CI smoke credits', exact: true }),
  ).toBeEnabled()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  expect(externalRequests).toEqual([])
})

// 触屏触控目标（add-ui-touch-targets 3.6）：粗指针下登录表单的输入框与提交按钮为 44，鼠标设备仍为 36。
// 完整的触屏截图与其余高度断言在 touch-targets.spec.ts（按需运行）。
test('login controls are 44px on touch screens and stay 36px with a mouse', async ({
  browser,
  baseURL,
}) => {
  for (const [touch, height] of [
    [true, 44],
    [false, 36],
  ] as const) {
    const context = await browser.newContext({
      ...(baseURL ? { baseURL } : {}),
      viewport: { width: 390, height: 844 },
      hasTouch: touch,
      isMobile: touch,
    })
    try {
      const page = await context.newPage()
      await stubTurnstile(page)
      await page.goto('/login')
      const form = page.getByRole('form', { name: 'Sign in with password' })
      await expect(form).toBeVisible()
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(touch)
      const heights = await form
        .locator('input:visible, button[type="submit"]')
        .evaluateAll((elements) => elements.map((element) => (element as HTMLElement).offsetHeight))
      expect(heights.length, '邮箱、密码与提交按钮').toBeGreaterThanOrEqual(3)
      for (const h of heights) expect(h).toBe(height)
    } finally {
      await context.close()
    }
  }
})

test('component preview is not served when UI_PREVIEW is off (production parity)', async ({
  request,
}) => {
  // playwright.smoke.config.ts 以 UI_PREVIEW=false 启动，与 production 不设该变量等价
  for (const path of ['/dev/ui', '/zh/dev/ui']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(404)
  }
})
