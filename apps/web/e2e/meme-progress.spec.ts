/// <reference lib="dom" />

import { grant } from '@memewhirl/credits'
import { createDb } from '@memewhirl/db'
import { newId } from '@memewhirl/shared'
import { expect, test } from '@playwright/test'
import { fixtureDb, hydrated, message, PASSWORD, register, simulateClientIp } from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

test('失效会话重新登录后恢复同一个 Hug 任务，选图按钮与账号入口使用品牌圆角', async ({ page }) => {
  test.slow()
  await simulateClientIp(page)
  await stubTurnstile(page)
  const email = `creator-${newId()}@example.com`
  await register(page, email, 'Creator')
  const menu = page.getByRole('button', {
    name: message('app_shell_account_menu').replace('{name}', 'Creator'),
    exact: true,
  })
  await expect(menu).toHaveCSS('border-top-left-radius', '9999px')

  const id = newId()
  const path = `/create?meme=hug&task=${id}`
  const sql = fixtureDb()
  try {
    const [task] =
      await sql`insert into ai_task (id, workspace_id, user_id, kind, meme_id, model_key, pricing,
      status, input, provider, provider_request_key, deadline_at)
      select ${id}, o.id, u.id, 'video', 'hug', 'fixture', '{}', 'running', '{}',
        'fixture', ${id}, now() + interval '1 hour'
      from "user" u join member m on m.user_id=u.id join organization o on o.id=m.organization_id
      where u.email=${email} and o.is_personal returning workspace_id`
    if (!task) throw new Error('Missing workspace for the seeded task')
    // 有足够积分时使用不可用的 Generate；积分不足时会显示可点的 Get credits。
    await grant(createDb(sql), {
      workspaceId: task.workspace_id,
      source: 'admin',
      sourceRef: id,
      amount: 8,
    })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto(path)
    // 任务进度在水合后经接口读取
    await hydrated(page)
    await expect(page.getByRole('progressbar')).toBeVisible()
    await expect(page.getByRole('link', { name: 'My videos' })).toBeVisible()
    const generate = page.getByRole('button', { name: 'Generate · 8 credits' })
    await expect(generate).toBeDisabled()
    await expect(generate).toHaveCSS('opacity', '1')
    await expect(generate).toHaveCSS('color', 'rgb(180, 180, 189)')
    expect(
      await generate.evaluate((button) => getComputedStyle(button, '::before').backgroundColor),
    ).toBe('rgb(36, 36, 45)')

    // 在切换的第一帧检查导航，防止浅色背景先出现而文字还在过渡。
    const navigation = await page.evaluate(async () => {
      const links = [...document.querySelectorAll('header[data-link-zone="nav"] a')].filter(
        (link) =>
          link.getClientRects().length > 0 &&
          ['AI Dance', 'AI Hug', 'Pricing', 'My videos'].includes(link.textContent?.trim() ?? ''),
      )
      const light = document.querySelector<HTMLButtonElement>('footer [data-theme-option="light"]')
      if (!light || light.disabled) throw new Error('浅色主题切换按钮不可用')
      light.click()
      await new Promise(requestAnimationFrame)
      return links.map((link) => [link.textContent?.trim(), getComputedStyle(link).color])
    })
    expect(navigation).toEqual(
      ['AI Dance', 'AI Hug', 'Pricing', 'My videos'].map((label) => [label, 'rgb(12, 12, 16)']),
    )
    await expect(generate).toHaveCSS('color', 'rgb(80, 80, 90)')
    expect(
      await generate.evaluate((button) => getComputedStyle(button, '::before').backgroundColor),
    ).toBe('rgb(232, 232, 225)')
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
    await hydrated(page)
    await expect(page.getByRole('progressbar')).toBeVisible()
  } finally {
    await sql.end()
  }
})
