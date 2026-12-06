import { expect, test } from '@playwright/test'
import { register } from '../e2e/fixtures.ts'
import { liveDb } from './live-env.ts'
import { buyPackOnStripe, expectBillingReturn, payOnStripeCheckout } from './stripe-checkout.ts'

// tasks.md 10.1：从定价页进入，在 Stripe 托管结账页用官方测试卡付款，回跳应用后
// 由真实签名回调入账：付款 succeeded，且一次性购买只发放一份积分包。
// 本地与 staging 共用（见 live-env.ts）；staging 上回调由 Stripe 直接投递到 workers.dev。
test('Stripe 测试卡购买积分包：从定价页结账、回跳与回调入账只发放一次积分', async ({ page }) => {
  const email = `stripe-live-${Date.now()}@example.com`
  await register(page, email)
  const slug = new URL(page.url()).pathname.split('/')[2] as string

  await page.goto('/pricing')
  const pack = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: '100 credits', exact: true }) })
  await expect(pack.getByText('$4.99', { exact: true })).toBeVisible()
  await pack.getByRole('link', { name: 'Buy 100 credits' }).click()
  await expect(page).toHaveURL(new RegExp(`/app/${slug}`))

  await buyPackOnStripe(page, slug, /^Buy 100 credits$/)
  await payOnStripeCheckout(page, email)
  await expectBillingReturn(page, slug)

  const sql = liveDb()
  try {
    // 真实回调异步到达：轮询直到付款入账
    await expect
      .poll(
        async () => {
          const rows = await sql`select p.status, p.kind, p.amount from payment p
            join organization o on o.id = p.workspace_id where o.slug = ${slug}`
          return rows.map((r) => `${r.kind}:${r.status}:${r.amount}`)
        },
        { timeout: 90_000, intervals: [2000] },
      )
      .toEqual(['one_time:succeeded:499'])
    const grants = await sql`select g.source, g.amount from credit_grant g
      join organization o on o.id = g.workspace_id where o.slug = ${slug} and g.source = 'purchase'`
    expect(grants.map((g) => `${g.source}:${g.amount}`)).toEqual(['purchase:100'])
    const subs = await sql`select s.status, s.provider from subscription s
      join organization o on o.id = s.workspace_id where o.slug = ${slug}`
    expect(subs).toHaveLength(0)
  } finally {
    await sql.end()
  }
})
