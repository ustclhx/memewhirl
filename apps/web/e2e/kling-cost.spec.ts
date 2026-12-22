import { expect, type Request, test } from '@playwright/test'
import { fillMessage, hydrated, message } from './fixtures.ts'

// Kling 成本页（openspec add-kling-cost-page tasks 5.3）：打开、填输入、结果正确；
// 操作期间没有非静态请求，任何请求与地址、存储都不带访客输入。
const PATH = '/kling-4-5-cost'
/** 不会出现在页面其他地方的余额 */
const BALANCE = '7310429'

function isStatic(request: Request, origin: string) {
  const url = new URL(request.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return true
  if (url.origin !== origin || request.method() !== 'GET') return false
  return (
    /^\/(assets|fonts|@fs|@id|src|node_modules|kling-cost)\//.test(url.pathname) ||
    /\.(woff2?|svg|png|webp|js|css)$/.test(url.pathname)
  )
}

test('Kling 成本页：草稿转高清与网页手填的结果正确，输入不外发', async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? 'http://localhost').origin
  let operating = false
  const outside: string[] = []
  const leaked: string[] = []
  page.on('request', (request) => {
    if (`${request.url()} ${request.postData() ?? ''}`.includes(BALANCE)) leaked.push(request.url())
    if (operating && !isStatic(request, origin))
      outside.push(`${request.method()} ${request.url()}`)
  })

  expect((await page.goto(PATH))?.status()).toBe(200)
  await hydrated(page)
  await page.waitForLoadState('networkidle')
  operating = true
  await expect(
    page.getByRole('heading', { level: 1, name: message('kling_cost_h1') }),
  ).toBeVisible()

  // 有脚本时计算器必须可见（无脚本的隐藏规则不能误伤）
  await expect(page.locator('[data-kling-calculator]')).toBeVisible()
  const result = page.locator('[data-kling-calculator]').getByRole('status')
  const field = (key: string) => page.getByRole('textbox', { name: message(key), exact: true })
  const choose = (key: string) =>
    page.getByRole('radio', { name: message(key), exact: true }).click()
  const usd = (value: string) => `US$${value}`

  // fal，5 秒，每条两份草稿再转高清，两条
  await choose('kling_cost_calc_mode_upgrade')
  await field('kling_cost_calc_clips_label').fill('2')
  await field('kling_cost_calc_drafts_label').fill('2')
  await expect(result).toContainText(usd('3.78'))
  await expect(result).toContainText(usd('1.89'))

  // 越界时说明原因，不留旧金额
  await field('kling_cost_calc_seconds_label').fill('46')
  await expect(field('kling_cost_calc_seconds_label')).toHaveAttribute('aria-invalid', 'true')
  await expect(result).not.toContainText('US$')

  // Kling 网页账户：余额 29、每条 10、做 3 条
  await choose('kling_cost_calc_source_web')
  await choose('kling_cost_calc_mode_direct')
  await field('kling_cost_calc_clips_label').fill('3')
  await expect(result).toContainText(message('kling_cost_empty_web'))
  await field('kling_cost_calc_web_credits_clip_label').fill('10')
  await field('kling_cost_calc_web_balance_label').fill('29')
  await expect(result).toContainText(
    fillMessage(message('kling_cost_result_web_fit'), { count: 2, total: 3 }),
  )
  await expect(result).toContainText(message('kling_cost_result_web_short_one'))

  // 换画质后清空扣分、保留余额
  await field('kling_cost_calc_web_balance_label').fill(BALANCE)
  await page.getByRole('radio', { name: '480p', exact: true }).click()
  await expect(page.getByText(message('kling_cost_calc_web_reset_notice'))).toBeVisible()
  await expect(field('kling_cost_calc_web_credits_clip_label')).toHaveValue('')
  await expect(field('kling_cost_calc_web_balance_label')).toHaveValue(BALANCE)

  expect(outside, '计算只能在浏览器本地完成').toEqual([])
  expect(leaked, '访客输入不能出现在任何请求里').toEqual([])
  expect(new URL(page.url()).search).toBe('')
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  )
  expect(stored).not.toContain(BALANCE)
})

test.describe('没有脚本', () => {
  test.use({ javaScriptEnabled: false })
  test('Kling 成本页：隐藏计算器并说明，示例、价格表与问答仍可读', async ({ page }) => {
    await page.goto(PATH)
    await expect(page.locator('[data-kling-calculator]')).toBeHidden()
    await expect(page.getByText(message('kling_cost_noscript'))).toBeVisible()
    await expect(
      page.getByRole('region', { name: message('kling_cost_calc_default_title') }),
    ).toContainText('US$')
    await expect(page.getByRole('table')).toContainText('US$')
  })
})
