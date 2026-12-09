import { createHash, randomUUID } from 'node:crypto'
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
import { workersAiSkipReason } from './workers-ai.ts'

// 模型登记、修改与审计用本地管理员会话验证。
test('saves media parameter schemas and records changes in the audit log', async ({ page }) => {
  // 用例在后台创建 workers-ai 图片模型；项目未启用 Workers AI 时下拉框没有该服务商。
  const skipReason = workersAiSkipReason()
  test.skip(skipReason !== null, skipReason ?? '')
  test.setTimeout(150_000)
  const sql = fixtureDb()
  const email = `admin-schema-${randomUUID()}@example.com`
  const key = `e2e-schema-${randomUUID().slice(0, 8)}`
  try {
    await simulateClientIp(page)
    await stubTurnstile(page)
    await register(page, email)
    const slug = new URL(page.url()).pathname.split('/')[2] ?? ''
    const [actor] = await sql`select u.id as user_id, o.id as workspace_id from "user" u
      join member m on m.user_id=u.id join organization o on o.id=m.organization_id
      where u.email=${email} and o.slug=${slug}`
    if (!actor) throw new Error('Missing admin workspace fixture')
    await sql`update "user" set role='admin' where id=${actor.user_id}`
    await grantStepUp(sql, actor.user_id)
    // 延迟客户端脚本，复现 SSR 表单可见但 React 尚未接管的窗口。
    let allowScripts = () => {}
    const scriptsReady = new Promise<void>((resolve) => {
      allowScripts = resolve
    })
    const gateScripts = async (route: import('@playwright/test').Route) => {
      if (route.request().resourceType() === 'script') await scriptsReady
      await route.continue()
    }
    await page.route('**/*', gateScripts)
    try {
      await page.goto('/admin/models/new', { waitUntil: 'commit' })
      // 新建模型单独一页；React 接管前表单保持禁用，SSR 阶段的输入与点击不会丢失
      await expect(
        page
          .getByRole('article', { name: 'New model' })
          .getByRole('button', { name: adminMessage('admin_create_model') }),
      ).toBeDisabled()
    } finally {
      allowScripts()
      await page.unroute('**/*', gateScripts)
    }
    await hydrated(page)
    const form = page.getByRole('article', { name: 'New model' })
    await expect(
      form.getByRole('button', { name: adminMessage('admin_create_model') }),
    ).toBeEnabled()
    await expect
      .poll(async () => {
        await chooseOption(
          form.getByRole('combobox', { name: adminMessage('admin_type'), exact: true }),
          'Video',
        )
        return form.getByRole('combobox', { name: 'Provider', exact: true }).count()
      })
      .toBe(1)
    await chooseOption(form.getByRole('combobox', { name: 'Provider', exact: true }), 'fal')
    await chooseOption(
      form.getByRole('combobox', { name: 'Insert reference template', exact: true }),
      'fal · Wan v2.2 turbo',
    )
    const wanSchema = JSON.parse(
      await form.getByLabel('Parameters schema (JSON)', { exact: true }).inputValue(),
    )
    expect(wanSchema.properties.resolution).toMatchObject({
      title: 'Resolution',
      enum: ['480p', '580p', '720p'],
      default: '720p',
    })
    expect(wanSchema.properties).not.toHaveProperty('duration')
    await chooseOption(
      form.getByRole('combobox', { name: adminMessage('admin_type'), exact: true }),
      'Image',
    )
    await chooseOption(form.getByRole('combobox', { name: 'Provider', exact: true }), 'workers-ai')
    await form.getByLabel('Key', { exact: true }).fill(key)
    await form.getByLabel('Provider model ID').fill('@cf/black-forest-labs/flux-1-schnell')
    await form.getByLabel('Plan tags (comma separated)').fill(key)
    await form.getByLabel('Sort', { exact: true }).fill('-1000')
    await form.getByLabel('Credits per call').fill('2')
    await form
      .getByLabel('Parameters schema (JSON)', { exact: true })
      .fill(JSON.stringify({ type: 'object', properties: { nested: { type: 'object' } } }))
    await form.getByRole('button', { name: adminMessage('admin_create_model') }).click()
    await expect(form.getByRole('status')).toContainText('schema')
    expect(await sql`select id from ai_model where key=${key}`).toHaveLength(0)
    expect(
      await sql`select id from audit_log where actor_user_id=${actor.user_id} and target_type='ai_model'`,
    ).toHaveLength(0)

    await chooseOption(
      form.getByRole('combobox', { name: 'Insert reference template', exact: true }),
      'Workers AI · FLUX schnell',
    )
    const initialSchema = JSON.parse(
      await form.getByLabel('Parameters schema (JSON)', { exact: true }).inputValue(),
    )
    expect(initialSchema.properties.steps).toMatchObject({ type: 'integer', default: 4 })
    await form.getByRole('button', { name: adminMessage('admin_create_model') }).click()
    // 保存后回到列表，新模型在表格里，点 key 进编辑页
    await expect(page).toHaveURL(/\/admin\/models(\?|$)/)
    const [created] = await sql`select id, params_schema from ai_model where key=${key}`
    await page.goto(`/admin/models/${created?.id}`)
    await hydrated(page)
    const card = page.getByRole('article', { name: `Model ${key}` })
    await expect(card).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 })
    expect(created?.params_schema).toEqual(initialSchema)

    const editedSchema = {
      type: 'object',
      properties: {
        prompt: { type: 'string', title: 'Scene', minLength: 5, default: 'A forest' },
        steps: { type: 'integer', title: 'Sampling steps', minimum: 1, maximum: 8, default: 6 },
        reference: { type: 'string', format: 'file', title: 'Reference image' },
        quality: { type: 'string', title: 'Quality', enum: ['standard', 'high'] },
        image_size: {
          type: 'string',
          title: 'Canvas size',
          enum: ['square', 'portrait'],
          default: 'portrait',
        },
      },
      required: ['prompt', 'steps', 'image_size'],
      additionalProperties: false,
    }
    await card
      .getByLabel('Parameters schema (JSON)', { exact: true })
      .fill(JSON.stringify(editedSchema))
    await card.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(/\/admin\/models(\?|$)/)
    const [saved] = await sql`select params_schema from ai_model where key=${key}`
    expect(saved?.params_schema).toEqual(editedSchema)
    const audits =
      await sql`select action,meta from audit_log where target_type='ai_model' and target_id=${String(created?.id)} order by id`
    const hash = (schema: unknown) =>
      createHash('sha256').update(JSON.stringify(schema)).digest('hex')
    expect(audits.map((audit) => audit.action)).toEqual(['ai.model_created', 'ai.model_updated'])
    expect(audits[0]?.meta.paramsSchema).toEqual({
      before: null,
      after: hash(created?.params_schema),
    })
    expect(audits[1]?.meta.paramsSchema).toEqual({
      before: hash(created?.params_schema),
      after: hash(saved?.params_schema),
    })
    expect(JSON.stringify(audits)).not.toContain('A forest')

    expect((await page.request.get(`/app/${slug}/media/new`)).status()).toBe(404)
    expect(await sql`select id from ai_task where model_key=${key}`).toHaveLength(0)
  } finally {
    await sql`delete from ai_model where key=${key}`
    await sql.end()
  }
})
