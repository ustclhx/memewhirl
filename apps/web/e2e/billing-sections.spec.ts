import { randomUUID } from 'node:crypto'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { expect, type Page, test } from '@playwright/test'
import { fixtureDb, gotoPricingReady, register, simulateClientIp } from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

// 首发购买目录不受误上架影响。保留窄屏布局和历史账务覆盖。
// 套餐与价格只在本用例内写入隔离库并在结束时删除；价格无支付密钥时不可购买，但足以作为分区的数据来源。

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
}

test('误上架后，账单、购买深链和公开定价仍只提供三档首发积分包', async ({ page }) => {
  const sql = fixtureDb()
  const suffix = randomUUID()
  const subPlan = randomUUID()
  const packPlan = randomUUID()
  const offerPrefix = `gate-sections-${suffix}`
  const features = sql.json({ ...DEFAULT_FREE_FEATURES })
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

    await gotoPricingReady(page, '/pricing', [100, 300, 750])
    // 冷缓存的首屏是快照，结构化数据只在服务端返回正式目录时输出；目录就绪后重新加载，读到的是写入后的目录
    await gotoPricingReady(page, '/pricing', [100, 300, 750])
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
    await sql`delete from plan_price where provider_price_id like ${`${offerPrefix}%`}`
    await sql`delete from plan_price where plan_id in (${subPlan}, ${packPlan})`
    await sql`delete from plan where id in (${subPlan}, ${packPlan})`
    await sql.end()
  }
})
