/// <reference lib="dom" />

import { newId } from '@memewhirl/shared'
import { expect, test } from '@playwright/test'
import { fixtureDb, PASSWORD, register, simulateClientIp } from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

test('失效会话重新登录后恢复同一个 Hug 任务，选图按钮与账号入口使用品牌圆角', async ({ page }) => {
  test.slow()
  await simulateClientIp(page)
  await stubTurnstile(page)
  const email = `creator-${newId()}@example.com`
  await register(page, email, 'Creator')
  const menu = page.getByRole('button', { name: 'Account menu: Creator' })
  await expect(menu).toHaveCSS('border-top-left-radius', '9999px')

  const id = newId()
  const path = `/create?meme=hug&task=${id}`
  const sql = fixtureDb()
  try {
    await sql`insert into ai_task (id, workspace_id, user_id, kind, meme_id, model_key, pricing,
      status, input, provider, provider_request_key, deadline_at)
      select ${id}, o.id, u.id, 'video', 'hug', 'fixture', '{}', 'running', '{}',
        'fixture', ${id}, now() + interval '1 hour'
      from "user" u join member m on m.user_id=u.id join organization o on o.id=m.organization_id
      where u.email=${email} and o.is_personal`
    await page.goto(path)
    await expect(page.getByRole('progressbar')).toBeVisible()
    const upload = page.getByRole('button', { name: 'Upload a picture' })
    await expect(upload).toHaveCSS('border-top-left-radius', '9999px')
    await expect(upload.locator('..')).toHaveCSS('border-top-left-radius', '16px')
    await sql`update session set expires_at=now() - interval '1 minute'
      where user_id=(select id from "user" where email=${email})`
    await expect(page).toHaveURL(
      (url) => url.pathname === '/login' && url.searchParams.get('redirect') === path,
    )
    const form = page.getByRole('form', { name: 'Sign in with password' })
    await form.getByLabel('Email', { exact: true }).fill(email)
    await form.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await form.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL((url) => url.pathname + url.search === path)
    await expect(page.getByRole('progressbar')).toBeVisible()
  } finally {
    await sql.end()
  }
})
