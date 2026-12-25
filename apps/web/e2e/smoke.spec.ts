import { randomUUID } from 'node:crypto'
import { expect, type Page, test } from '@playwright/test'
import { login, message, register, signOutFromAccountMenu, simulateClientIp } from './fixtures.ts'
import { countSmokePurchases, setSmokePriceActive, smokePackKey } from './smoke-setup.ts'
import { stubTurnstile } from './turnstile.ts'

const smokePackPath = `/app?pack=${smokePackKey}`

/**
 * 账单页余额：按文案键拼出「标签 + 数字」，与元素全文精确比较（「100,000」不能满足「100」），不依赖余额数字所在的标签结构。
 * 衍生项目改了余额文案只要沿用 billing_page_available 就不用改；换成别的文案键时改这里。
 */
function availableCredits(page: Page, count: number) {
  return page.getByText(`${message('billing_page_available')} ${count}`, { exact: true })
}

test('register, sign out/in, and buy a credit pack through the local provider', async ({
  page,
  context,
  baseURL,
}) => {
  // 注册、两次结账和刷新串在一条用例里，编译后的服务也接近 60 秒，开发服务器首次编译更慢。
  test.setTimeout(120_000)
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
  await expect(
    page.getByRole('heading', { name: message('app_shell_nav_home'), level: 1 }),
  ).toBeVisible()

  // 经个人菜单真实点击退出
  await signOutFromAccountMenu(page, 'Workspace Owner')
  await page.goto('/pricing')
  const buy = page.getByRole('link', { name: 'Buy 100 credits', exact: true })
  await expect(buy).toHaveAttribute('href', smokePackPath)
  await buy.click()
  await expect(page).toHaveURL(/\/login\?/)
  expect(new URL(page.url()).searchParams.get('redirect')).toBe(smokePackPath)
  await login(page, email, page.url())
  await expect(page).toHaveURL(/\/billing-return\?/, { timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Simulate payment' })).toBeVisible()
  await expect(page.getByText('$4.99', { exact: true })).toBeVisible()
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
  await expect(availableCredits(page, 100)).toBeVisible()

  await page.goto('/pricing')
  await buy.click()
  await expect(page).toHaveURL(/\/billing-return\?/, { timeout: 20_000 })
  await expect(page.getByText('$4.99', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Cancel', exact: true }).click()
  await expect(availableCredits(page, 100)).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  // 一笔已付、一笔取消的待付款：之后打开或刷新积分包链接都不能再建订单（含待付款）。
  const orders = await countSmokePurchases(email)
  expect(orders).toBe(2)
  // 收藏或刷新积分包链接只显示该包；只有新的购买点击可以再创建订单。
  await page.goto(smokePackPath)
  const buyAgain = page.getByRole('button', { name: 'Buy 100 credits', exact: true })
  await expect(buyAgain).toBeEnabled({ timeout: 20_000 })
  expect(await countSmokePurchases(email)).toBe(orders)
  await page.reload()
  await expect(buyAgain).toBeEnabled({ timeout: 20_000 })
  expect(await countSmokePurchases(email)).toBe(orders)
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2)
  expect(externalRequests).toEqual([])
})

test('dev server serves the scripts pages are built from', async ({ request }) => {
  const response = await request.get('/@vite/client')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toMatch(/javascript/)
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
