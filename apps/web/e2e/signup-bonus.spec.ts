import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import templateConfig from '../../../template.config.ts'
import { emailLink, fixtureDb, register, simulateClientIp } from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

test('signup credits require email verification and repeat claims grant only once', async ({
  page,
}) => {
  test.skip(
    templateConfig.auth.requireEmailVerification,
    'This flow begins with an unverified session',
  )
  // 衍生项目可把注册赠送设为 0：此时账户页没有领取入口，用例不适用。
  test.skip(
    templateConfig.billing.signupBonusCredits === 0,
    'billing.signupBonusCredits 为 0，无注册赠送',
  )
  const email = `signup-${randomUUID()}@example.com`
  const sql = fixtureDb()
  try {
    await simulateClientIp(page)
    await stubTurnstile(page)
    await register(page, email)
    const [account] = await sql`select id from "user" where email=${email}`
    if (!account) throw new Error('Missing registered fixture')
    await page.goto('/account')
    const sendLink = page.getByRole('button', { name: 'Email me a verification link', exact: true })
    await expect(sendLink).toBeVisible()
    await expect(
      page.getByText(
        `If you qualify, you'll get ${templateConfig.billing.signupBonusCredits} ${templateConfig.billing.signupBonusCredits === 1 ? 'credit' : 'credits'} in your account.`,
        { exact: false },
      ),
    ).toBeVisible()
    expect(
      await sql`select id from credit_grant where workspace_id=${account.id} and source='signup'`,
    ).toHaveLength(0)
    await sendLink.click()
    await expect(
      page.getByText('Verification email sent. Check your inbox and open the link.'),
    ).toBeVisible()
    await page.goto(await emailLink(email))
    await expect(page).toHaveURL(/\/account\/?$/)
    await expect(
      page.getByRole('button', { name: 'Claim signup credits', exact: true }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Claim signup credits', exact: true }).click()
    await expect(page.getByText('Signup credits have already been claimed.')).toBeVisible()
    const grants =
      await sql`select amount from credit_grant where workspace_id=${account.id} and source='signup'`
    expect(grants).toEqual([{ amount: templateConfig.billing.signupBonusCredits }])
  } finally {
    await sql.end()
  }
})
