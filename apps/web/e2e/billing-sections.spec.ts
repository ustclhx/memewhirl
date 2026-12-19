import { randomUUID } from 'node:crypto'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { type Browser, expect, type Page, test } from '@playwright/test'
import {
  adminMessage,
  fixtureDb,
  gotoPricingReady,
  grantStepUp,
  register,
  simulateClientIp,
} from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

// 首发购买目录不受误上架影响。保留窄屏布局和历史账务覆盖。
// 套餐与价格只在本用例内写入隔离库并在结束时删除；价格无支付密钥时不可购买，但足以作为分区的数据来源。

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
}

/**
 * 公开定价目录在进程内和共享缓存里留着，直接改库不会马上反映到公开页。
 * 这里走现有刷新入口：管理员在后台保存套餐的模型授权，服务端事务提交后从业务库重读目录并写入缓存
 * （admin-plans.functions.ts 的 refreshAfterSave）。每次调用切换「所有模型」勾选，保证每次都是一次真实保存。
 */
async function adminPricingRefresher(
  browser: Browser,
  sql: ReturnType<typeof fixtureDb>,
  planKey: string,
) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await simulateClientIp(page)
  await stubTurnstile(page)
  const email = `billing-sections-admin-${randomUUID()}@example.com`
  await register(page, email)
  const [account] = await sql`select id from "user" where email=${email}`
  if (!account) throw new Error('Missing admin fixture')
  await sql`update "user" set role='admin' where id=${account.id}`
  await grantStepUp(sql, account.id)
  await page.goto(`/admin/billing/plans?q=${planKey}`)
  const editor = page.getByRole('article', { name: `Plan ${planKey}` })
  const allModels = editor.getByRole('checkbox', {
    name: adminMessage('admin_all_models'),
    exact: true,
  })
  let on = false
  return {
    async refresh() {
      on = !on
      await allModels.setChecked(on)
      await editor.getByRole('button', { name: adminMessage('admin_save_model_access') }).click()
      await expect(editor.getByRole('status')).toHaveText(adminMessage('admin_saved'))
    },
    close: () => context.close(),
  }
}

test('误上架后，账单、购买深链和公开定价仍只提供三档首发积分包', async ({ page, browser }) => {
  const sql = fixtureDb()
  const suffix = randomUUID()
  const subPlan = randomUUID()
  const packPlan = randomUUID()
  const offerPrefix = `gate-sections-${suffix}`
  const features = sql.json({ ...DEFAULT_FREE_FEATURES })
  const packKey = `e2e-pack-${suffix}`
  const markerName = `E2E Pack ${suffix.slice(0, 8)}`
  let originalName: string | undefined
  let admin: Awaited<ReturnType<typeof adminPricingRefresher>> | undefined
  try {
    await sql`insert into plan (id, key, name, type, credits, credit_expiry_days, features, active)
      values (${subPlan}, ${`e2e-sub-${suffix}`}, 'Sections Pro', 'subscription', 1000, null, ${features}, true),
             (${packPlan}, ${`e2e-pack-${suffix}`}, 'Sections Pack', 'credit_pack', 500, null, ${features}, true)`
    await sql`insert into plan_price (id, plan_id, provider, provider_price_id, interval, amount, currency, active)
      values (${randomUUID()}, ${subPlan}, 'stripe', ${`e2e-sub-${suffix}`}, 'month', 1900, 'usd', true),
             (${randomUUID()}, ${packPlan}, 'stripe', ${`e2e-pack-${suffix}`}, null, 500, 'usd', true)`

    // 独立启用三档测试报价，结束时只清理自己创建的行。
    await sql`insert into plan_price (id,plan_id,provider,provider_price_id,amount,currency)
      select gen_random_uuid(), p.id, 'stripe', ${offerPrefix} || p.key, v.amount, 'USD'
      from plan p join (values ('credits_100',499),('credits_300',1299),('credits_750',2999)) v(key,amount) on p.key=v.key`

    await simulateClientIp(page)
    await stubTurnstile(page)
    await register(page, `billing-sections-${suffix}@example.com`)
    const workspacePath = new URL(page.url()).pathname.replace(/\/$/, '')
    await page.goto(`${workspacePath}/billing`)

    await expect(page.getByRole('heading', { name: 'Billing', exact: true })).toBeVisible()
    const subscription = page.getByRole('region', { name: 'Subscription', exact: true })
    await expect(subscription).toHaveCount(0)
    const balance = page.getByRole('region', { name: 'Credit balance' })
    await expect(balance.getByText('Available credits: 0')).toBeVisible()
    await expect(balance.getByRole('heading', { name: /Subscription credits/ })).toHaveCount(0)
    await expect(balance.getByRole('heading', { name: 'Credit packs', exact: true })).toBeVisible()
    await expect(balance.getByRole('heading', { name: 'Free credits' })).toBeVisible()
    const packs = page.getByRole('region', { name: 'Buy credit packs' })
    await expect(packs.getByRole('button', { name: /^Buy / })).toHaveCount(3)
    await expect(packs.getByRole('button', { name: 'Buy Sections Pack' })).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Payment method' })).toHaveCount(0)
    await expect(page.getByText('Payments are currently unavailable.')).toBeVisible()
    await expect(packs.getByRole('button', { name: 'Buy 100 credits' })).toBeDisabled()
    for (const count of [12, 37, 93])
      await expect(packs.getByText(`Up to ${count} videos`)).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(balance.getByRole('heading', { name: 'Free credits' })).toBeVisible()
    await expectNoHorizontalScroll(page)

    await page.evaluate(
      (pack) => sessionStorage.setItem('memewhirl:buy-pack', pack),
      `e2e-pack-${suffix}`,
    )
    await page.goto(`${workspacePath}/billing?pack=e2e-pack-${suffix}`)
    await expect(packs.getByRole('button', { name: /^Buy / })).toHaveCount(0)
    await expect(packs).toContainText('unavailable')
    await expect(page).toHaveURL(/\/billing\?pack=/)

    // 误上架数据已写入：给合法的 100 积分包换一个本轮唯一的名称，再走后台保存触发的刷新，
    // 公开页出现这个名称才证明服务端读到的是写入后的目录；之后才检查误上架项不存在。
    const [original] = await sql`select name from plan where key='credits_100'`
    originalName = original?.name
    await sql`update plan set name=${markerName} where key='credits_100'`
    admin = await adminPricingRefresher(browser, sql, packKey)
    await admin.refresh()
    await gotoPricingReady(page, '/pricing', [100, 300, 750])
    await expect(page.getByText(markerName, { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('a[aria-label^="Buy "]')).toHaveCount(3)
    await expect(page.getByText('Sections Pack', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Sections Pro', { exact: true })).toHaveCount(0)
    const products = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((scripts) =>
        scripts
          .map((script) => JSON.parse(script.textContent ?? '{}'))
          .filter((item) => item['@type'] === 'Product')
          .map((item) => item.productID),
      )
    expect(products).toEqual(['credits_100', 'credits_300', 'credits_750'])
    await expectNoHorizontalScroll(page)
  } finally {
    try {
      // 名称改回去后再刷新一次，并核对公开页已显示原名：刷新失败或没生效都要报错，免得后面的用例读到临时名称。
      // 验证失败时下面的 finally 仍然关闭上下文、清理临时数据。
      if (originalName !== undefined) {
        await sql`update plan set name=${originalName} where key='credits_100'`
        if (admin) {
          await admin.refresh()
          await gotoPricingReady(page, '/pricing', [100, 300, 750])
          await expect(page.getByText(originalName, { exact: true })).toBeVisible()
          await expect(page.getByText(markerName, { exact: true })).toHaveCount(0)
        }
      }
    } finally {
      await admin?.close().catch(() => undefined)
      await sql`delete from plan_price where provider_price_id like ${`${offerPrefix}%`}`
      await sql`delete from plan_price where plan_id in (${subPlan}, ${packPlan})`
      await sql`delete from plan where id in (${subPlan}, ${packPlan})`
      await sql.end()
    }
  }
})
