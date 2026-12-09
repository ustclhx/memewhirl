import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  adminMessage,
  fixtureDb,
  grantStepUp,
  hydrated,
  register,
  simulateClientIp,
} from './fixtures.ts'
import { chooseOption } from './select.ts'
import { stubTurnstile } from './turnstile.ts'

test('ordinary users receive 404, and administrators can disclose and review a takedown report', async ({
  page,
}) => {
  test.slow()
  const path = '/admin/takedown-reports'
  const sql = fixtureDb()
  const id = randomUUID()
  const targetUrl = `https://example.test/work/${id}`
  const contact = `claimant-${id}@example.test`
  const email = `reviewer-${id}@example.test`
  const note = 'Reviewed the original work and verified the claim.'
  const audit = () => sql`select action, actor_user_id, meta from audit_log
    where target_type='takedown_report' and target_id=${id} order by created_at, id`
  try {
    await sql`insert into takedown_report
      (id,category,target_url,description,contact_email,declaration,network_hash)
      values (${id},'copyright',${targetUrl},${id},${contact},true,${id})`
    await simulateClientIp(page)
    await stubTurnstile(page)
    await register(page, email)
    const denied = await page.goto(path)
    expect(denied?.status()).toBe(404)
    expect(await denied?.text()).not.toContain(targetUrl)

    const [admin] = await sql`update "user" set role='admin' where email=${email} returning id`
    if (!admin) throw new Error('Missing reviewer fixture')
    const list = await page.goto(path)
    expect(list?.status()).toBe(200)
    expect(await list?.text()).not.toContain(contact)
    await hydrated(page)
    const row = page.getByRole('row').filter({ hasText: id })
    await expect(row).toBeVisible()
    expect(await audit()).toEqual([])

    await row.getByRole('button', { name: 'View report' }).click()
    const dialog = page.getByRole('dialog', { name: 'Report details' })
    await expect(dialog.getByText(contact, { exact: true })).toBeVisible()
    const disclosure = { action: 'takedown.view_contact', actor_user_id: admin.id, meta: null }
    expect(await audit()).toEqual([disclosure])
    await chooseOption(dialog.getByRole('combobox', { name: 'Decision' }), 'Rejected')
    const save = dialog.getByRole('button', { name: 'Save decision' })
    await dialog.getByLabel('Review note').fill('  ')
    await expect(save).toBeDisabled()
    await dialog.getByLabel('Review note').fill(note)
    await save.click()
    await expect(dialog).toHaveCount(0)
    await expect(row).toHaveCount(0)

    await chooseOption(page.getByRole('combobox', { name: 'Status' }), 'Rejected')
    await page.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(row).toBeVisible()
    expect(await audit()).toEqual([
      disclosure,
      { action: 'takedown.review', actor_user_id: admin.id, meta: { status: 'rejected' } },
    ])
    const [reviewed] = await sql`select status,resolution_note,resolved_by
      from takedown_report where id=${id}`
    expect(reviewed).toEqual({ status: 'rejected', resolution_note: note, resolved_by: admin.id })
  } finally {
    await sql`delete from takedown_report where id=${id}`
    await sql`update "user" set role='user' where email=${email}`
    await sql.end()
  }
})

test('an admin can close a blocked picture appeal without a file and find the decision for their reply', async ({
  page,
}) => {
  test.slow()
  const sql = fixtureDb()
  const id = randomUUID()
  const email = `reviewer-${id}@example.test`
  const contact = `appellant-${id}@example.test`
  const note = 'The review record and appeal details confirm the picture was blocked in error.'
  try {
    await sql`insert into takedown_report (id,category,description,contact_email,declaration,network_hash)
      values (${id},'other',${`My picture was blocked. Reference ${id}`},${contact},true,${id})`
    await simulateClientIp(page)
    await stubTurnstile(page)
    await register(page, email)
    await sql`update "user" set role='admin' where email=${email}`
    await page.goto('/admin/takedown-reports')
    await hydrated(page)
    const row = page.getByRole('row').filter({ hasText: id })
    const dialog = page.getByRole('dialog', { name: 'Report details' })
    await row.getByRole('button', { name: 'View report' }).click()
    await chooseOption(dialog.getByRole('combobox', { name: 'Decision' }), {
      value: 'appeal_upheld',
    })
    await dialog.getByLabel('Review note').fill(note)
    await dialog.getByRole('button', { name: 'Save decision' }).click()
    await expect(row).toHaveCount(0)
    await chooseOption(page.getByRole('combobox', { name: 'Status' }), { value: 'appeal_upheld' })
    await page.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(row.getByText(adminMessage('admin_takedown_appeal_upheld'))).toBeVisible()
    await row.getByRole('button', { name: 'View report' }).click()
    await expect(dialog.getByText(note, { exact: true })).toBeVisible()
    await expect(dialog.getByText(contact, { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: /Take down/ })).toHaveCount(0)
  } finally {
    await sql`delete from takedown_report where id=${id}`
    await sql`update "user" set role='user' where email=${email}`
    await sql.end()
  }
})

for (const { category, lateSensitive, decision } of [
  { category: 'copyright', lateSensitive: false, decision: 'resolved' },
  { category: 'adult_or_minor', lateSensitive: false, decision: 'resolved' },
  { category: 'likeness', lateSensitive: true, decision: 'rejected' },
  { category: 'copyright', lateSensitive: true, decision: 'resolved' },
] as const) {
  test(`${category}: ${lateSensitive ? 'late sensitive classification' : 'verified removal'} before ${decision}`, async ({
    page,
    baseURL,
  }) => {
    test.slow()
    const sql = fixtureDb()
    const fileId = randomUUID()
    const uploader = randomUUID()
    const workspace = randomUUID()
    const report = randomUUID()
    const token = randomUUID()
    const email = `reviewer-${report}@example.test`
    const sensitive = category === 'adult_or_minor'
    const fileUrl = new URL(`/api/files/shared/${token}`, baseURL).href
    const reportedUrl = sensitive ? `https://example.test/repost/${report}` : fileUrl
    try {
      await sql`insert into "user" (id,name,email) values
        (${uploader},'Fixture uploader',${`uploader-${report}@example.test`})`
      await sql`insert into organization (id,name,slug) values (${workspace},'Fixture',${workspace})`
      await sql`insert into file (id,workspace_id,user_id,purpose,status,r2_key,mime,size,public_token)
        values (${fileId},${workspace},${uploader},'ai_output','ready',${fileId},'video/mp4',100,${token})`
      await sql`insert into takedown_report (id,category,target_url,contact_email,declaration,network_hash)
        values (${report},${category},${reportedUrl},${`reporter-${report}@example.test`},true,${report})`
      await simulateClientIp(page)
      await stubTurnstile(page)
      await register(page, email)
      const [admin] = await sql`update "user" set role='admin' where email=${email} returning id`
      if (!admin) throw new Error('Missing reviewer fixture')
      await grantStepUp(sql, String(admin.id))

      await page.goto('/admin/takedown-reports')
      await hydrated(page)
      const row = page.getByRole('row').filter({ hasText: sensitive ? report : token })
      await row.getByRole('button', { name: 'View report' }).click()
      const dialog = page.getByRole('dialog', { name: 'Report details' })
      if (sensitive) {
        await expect(dialog.getByRole('button', { name: /Take down/ })).toHaveCount(0)
        const original = dialog.getByRole('textbox', {
          name: adminMessage('admin_takedown_verified_link'),
        })
        await original.fill(reportedUrl)
        await dialog.getByRole('button', { name: adminMessage('admin_takedown_lookup') }).click()
        await expect(dialog.getByRole('alert')).toHaveText(adminMessage('admin_takedown_no_match'))
        await original.fill(fileUrl)
        await dialog.getByRole('button', { name: adminMessage('admin_takedown_lookup') }).click()
      }
      await expect(dialog.getByText(fileId, { exact: true })).toBeVisible()
      await expect(dialog.getByRole('link', { name: uploader })).toHaveAttribute(
        'href',
        `/admin/users/${uploader}`,
      )
      await expect(
        dialog.getByRole('combobox', { name: adminMessage('admin_takedown_decision') }),
      ).toHaveCount(0)
      if (!sensitive && process.env.EVIDENCE_DIR) {
        await dialog.screenshot({
          path: join(process.env.EVIDENCE_DIR, 'takedown-file-dialog.png'),
        })
      }
      await dialog
        .getByRole('button', {
          name: adminMessage(sensitive ? 'admin_takedown_remove_ban' : 'admin_takedown_remove'),
          exact: true,
        })
        .click()
      await expect(
        dialog.getByText(
          adminMessage(sensitive ? 'admin_takedown_removed_banned' : 'admin_takedown_removed'),
          { exact: true },
        ),
      ).toBeVisible()
      const [outcome] = await sql`select r.status, u.banned from takedown_report r, "user" u
        where r.id=${report} and u.id=${uploader}`
      expect(outcome).toEqual({ status: 'open', banned: sensitive })
      expect((await page.request.get(fileUrl, { maxRedirects: 0 })).status()).toBe(404)

      if (lateSensitive) {
        // 一个账号在工单打开期间被另处永久封禁；重新打开时须按当前状态决定是否再封。
        const alreadyBanned = decision === 'resolved'
        if (alreadyBanned) await sql`update "user" set banned=true where id=${uploader}`
        await page.keyboard.press('Escape')
        await row.getByRole('button', { name: 'View report' }).click()
        if (alreadyBanned) {
          await expect(
            dialog.getByText(adminMessage('admin_takedown_removed_banned')),
          ).toBeVisible()
        }
        await expect(dialog.getByRole('link', { name: uploader })).toBeVisible()
        await chooseOption(dialog.getByRole('combobox', { name: 'Decision' }), { value: decision })
        await dialog.getByLabel('Review note').fill('Initial review.')
        await dialog
          .getByRole('checkbox', { name: adminMessage('admin_takedown_sensitive') })
          .check()
        await expect(dialog.getByRole('button', { name: 'Save decision' })).toHaveCount(0)
        await expect(dialog.getByRole('combobox', { name: 'Decision' })).toHaveCount(0)
        await dialog
          .getByRole('button', {
            name: adminMessage(
              alreadyBanned ? 'admin_takedown_confirm_sensitive' : 'admin_takedown_ban',
            ),
            exact: true,
          })
          .click()
        await expect(dialog.getByRole('combobox', { name: 'Decision' })).toBeVisible()
        const [afterBan] =
          await sql`select r.status, u.banned, u.ban_expires from takedown_report r, "user" u
          where r.id=${report} and u.id=${uploader}`
        expect(afterBan).toEqual({ status: 'open', banned: true, ban_expires: null })
        await page.keyboard.press('Escape')
        await row.getByRole('button', { name: 'View report' }).click()
        await expect(dialog.getByText(adminMessage('admin_takedown_removed_banned'))).toBeVisible()
        await expect(dialog.getByRole('checkbox')).toHaveCount(0)
        await expect(
          dialog.getByRole('button', { name: adminMessage('admin_takedown_ban'), exact: true }),
        ).toHaveCount(0)
      }

      await chooseOption(
        dialog.getByRole('combobox', { name: adminMessage('admin_takedown_decision') }),
        { value: decision },
      )
      await dialog
        .getByLabel('Review note')
        .fill('Matched the reported video to the original file.')
      await dialog.getByRole('button', { name: 'Save decision' }).click()
      await expect(dialog).toHaveCount(0)
      await expect(row).toHaveCount(0)
      const [decided] = await sql`select status from takedown_report where id=${report}`
      expect(decided?.status).toBe(decision)
    } finally {
      await sql`delete from takedown_report where id=${report}`
      await sql`delete from file where id=${fileId}`
      await sql`update organization set deleted_at=now() where id=${workspace}`
      await sql`update "user" set role='user' where email=${email}`
      await sql.end()
    }
  })
}
