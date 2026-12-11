import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDb } from '@memewhirl/db'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { expect, type Page, test } from '@playwright/test'
import { isStudioGalleryEnabled } from '../../../plugins/studio/src/kinds.ts'
import { seedStudioOutput } from '../../../plugins/studio/test/works-fixtures.ts'
import templateConfig from '../../../template.config.ts'
import { fixtureDb, hydrated, message, register, simulateClientIp } from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

test.skip(!templateConfig.plugins.studio, 'The studio plugin is disabled')

const EVIDENCE = resolve(
  process.env.EVIDENCE_DIR ??
    fileURLToPath(new URL('../../../test-results/evidence', import.meta.url)),
  'add-media-studio/group-8',
)

// 中性占位图（渐变），截图比 1×1 像素更接近真实结果的版面
const PREVIEW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d4d4d8"/><stop offset="1" stop-color="#71717a"/></linearGradient></defs>
<rect width="1024" height="1024" fill="url(#g)"/><circle cx="720" cy="300" r="120" fill="#fafafa" opacity=".6"/>
<path d="M0 820 L320 520 L560 760 L760 600 L1024 860 V1024 H0Z" fill="#3f3f46" opacity=".7"/></svg>`

test.beforeEach(async ({ page }) => {
  await simulateClientIp(page)
  await stubTurnstile(page)
  // 空间文件接口与公开媒体地址都返回占位图（本地 R2 没有对应对象）
  for (const pattern of ['**/api/files/**', '**/media/w/**'])
    await page.route(pattern, (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: PREVIEW_SVG }),
    )
})

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus)
    await page.screenshot({ path: info.outputPath('failure.png'), fullPage: true })
})

function actionDb() {
  const url = readLocalEnv('DATABASE_URL')
  if (!url || !/^\/memewhirl_wt_[a-z0-9_]+$/.test(new URL(url).pathname))
    throw new Error('Studio e2e requires an isolated worktree database')
  return createDb({ connectionString: url })
}

async function workspaceFixture(page: Page) {
  const email = `studio-${randomUUID()}@example.com`
  await register(page, email)
  const slug = new URL(page.url()).pathname.split('/')[2] ?? ''
  const sql = fixtureDb()
  try {
    const [row] = await sql`select o.id as "workspaceId", u.id as "userId"
      from organization o join member m on m.organization_id = o.id
      join "user" u on u.id = m.user_id where o.slug = ${slug} and u.email = ${email}`
    if (!row) throw new Error('Registered workspace fixture missing')
    return { slug, workspaceId: String(row.workspaceId), userId: String(row.userId) }
  } finally {
    await sql.end()
  }
}

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const

/** 截图证据：桌面 / 手机 × 浅 / 深，写入 EVIDENCE_DIR，与 docs/design-system/prototypes/media-studio 对照。 */
async function shoot(
  page: Page,
  name: string,
  variants: (keyof typeof VIEWPORTS)[] = ['desktop', 'mobile'],
) {
  mkdirSync(EVIDENCE, { recursive: true })
  const original = page.viewportSize()
  for (const viewport of variants) {
    await page.setViewportSize(VIEWPORTS[viewport])
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.waitForTimeout(700)
      if (viewport === 'mobile')
        expect(
          await page.evaluate(() =>
            [...document.querySelectorAll('body *')]
              .filter((element) => element.getBoundingClientRect().right > 391)
              .slice(0, 5)
              .map((element) => `${element.tagName}.${element.className}`),
          ),
          `${name} elements overflowing 390px`,
        ).toEqual([])
      if (viewport === 'mobile')
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${name} has no horizontal scroll at 390px`,
        ).toBeLessThanOrEqual(390)
      await page.screenshot({
        path: `${EVIDENCE}/${name}-${viewport}-${scheme}.png`,
        fullPage: true,
      })
    }
  }
  await page.emulateMedia({ colorScheme: 'light' })
  if (original) await page.setViewportSize(original)
}

test('legacy creation endpoints return 404 without creating a task or holding credits', async ({
  page,
}) => {
  const workspace = await workspaceFixture(page)
  const paths = [`/app/${workspace.slug}/media/new`, `/app/${workspace.slug}/studio`]
  for (const path of paths) {
    expect((await page.request.get(path, { maxRedirects: 0 })).status()).toBe(404)
  }
  const data = {
    workspaceId: workspace.workspaceId,
    modelKey: 'fixture',
    params: { prompt: 'custom' },
  }
  for (const path of ['/api/ai/tasks', '/api/v1/tasks']) {
    expect((await page.request.post(path, { data })).status()).toBe(404)
  }
  // 从本地 Vite 客户端模块取得实际 RPC 地址与传输编码。
  const moduleUrl =
    '/@fs' +
    fileURLToPath(new URL('../../../plugins/studio/src/web/submit.functions.ts', import.meta.url))
  const response = page.waitForResponse(
    (response) => response.url().includes('/_serverFn/') && response.request().method() === 'POST',
  )
  await page.evaluate(
    async ({ moduleUrl, slug }) => {
      const { submitStudio } = await import(moduleUrl)
      await submitStudio({
        data: { slug, modelKey: 'fixture', mode: 'video', prompt: 'custom', params: {} },
      }).catch(() => {})
    },
    { moduleUrl, slug: workspace.slug },
  )
  expect((await response).status()).toBe(404)
  const sql = fixtureDb()
  try {
    expect(
      await sql`select id from ai_task where workspace_id=${workspace.workspaceId}`,
    ).toHaveLength(0)
    expect(
      await sql`select id from credit_hold where workspace_id=${workspace.workspaceId}`,
    ).toHaveLength(0)
  } finally {
    await sql.end()
  }
})

test('publishes an existing work when the gallery is on, then unpublishes and deletes it in My videos', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await page.setViewportSize(VIEWPORTS.desktop)
  const workspace = await workspaceFixture(page)
  const db = actionDb()
  try {
    const task = await seedStudioOutput(db, workspace, {
      kind: templateConfig.ai.video ? 'video' : 'image',
      input: { params: {}, userPrompt: 'A cabin in the mountains at dawn' },
    })
    await page.goto(`/app/${workspace.slug}/studio/works`)
    // 更多操作菜单在水合后才能打开，水合前点击没有反应
    await hydrated(page)
    await expect(page.locator(`a[href="/app/${workspace.slug}/studio"]`)).toHaveCount(0)
    const galleryEnabled = isStudioGalleryEnabled(templateConfig)
    const title = galleryEnabled ? 'Mountain cabin' : 'A cabin in the mountains at dawn'
    const card = page.getByRole('article', { name: title })
    if (galleryEnabled) {
      await page
        .getByRole('article')
        .getByRole('button', { name: message('studio_publish'), exact: true })
        .click()
      const dialog = page.getByRole('dialog', { name: 'Publish to gallery' })
      await expect(dialog.getByLabel('Title')).toHaveValue('A cabin in the mountains at dawn')
      await expect(dialog.getByTestId('studio-publish-quota')).toHaveText(
        message('studio_publish_quota').replace('{remaining}', '20').replace('{limit}', '20'),
      )
      await dialog.getByLabel('Title').fill('Mountain cabin')
      await dialog
        .getByRole('button', { name: message('studio_publish_submit'), exact: true })
        .click()
      await expect(dialog).toHaveCount(0)

      // 我的作品：已公开筛选中显示待审核，取消发布后变为未公开，再删除
      await page.goto(`/app/${workspace.slug}/studio/works?visibility=public`)
      await expect(card.getByTestId('studio-work-state')).toHaveText('In review')
      await expect(page.getByTestId('studio-works-quota')).toHaveText(
        message('studio_publish_quota').replace('{remaining}', '19').replace('{limit}', '20'),
      )
      // SSR 首屏先于水合可见：重试点击直到筛选生效
      await expect(async () => {
        await page
          .getByRole('group', { name: message('studio_filter_visibility') })
          .getByRole('button', { name: 'All' })
          .click()
        await expect(page).toHaveURL(/\/studio\/works$/, { timeout: 1_000 })
      }).toPass({ timeout: 15_000 })
      await shoot(page, 'works')
      await card.getByRole('button', { name: 'Unpublish' }).click()
      await expect(card.getByTestId('studio-work-state')).toHaveText('Private')
      const sql = fixtureDb()
      try {
        const [work] =
          await sql`select visibility, version from studio_work where file_id=${task.fileId}`
        expect(work?.visibility).toBe('private')
      } finally {
        await sql.end()
      }

      // 再次打开发布对话框（取消发布后沿用原标题）作截图证据，然后关闭
      await card.getByRole('button', { name: message('studio_publish'), exact: true }).click()
      await expect(
        page.getByRole('dialog', { name: 'Publish to gallery' }).getByLabel('Title'),
      ).toHaveValue('Mountain cabin')
      await shoot(page, 'works-publish-dialog', ['desktop'])
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.setViewportSize(VIEWPORTS.mobile)
      await page.getByRole('button', { name: 'Work actions: Mountain cabin' }).click()
      await page.getByRole('menuitem', { name: message('studio_publish') }).click()
      await expect(page.getByRole('dialog', { name: 'Publish to gallery' })).toBeVisible()
      await shoot(page, 'works-publish-sheet', ['mobile'])
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.setViewportSize(VIEWPORTS.desktop)
    } else {
      // 画廊关闭：我的作品不显示发布入口与可见性筛选，作品只能下载或删除
      await expect(card).toBeVisible()
      await expect(page.getByLabel(message('studio_filter_visibility'))).toHaveCount(0)
      await expect(
        card.getByRole('button', { name: message('studio_publish'), exact: true }),
      ).toHaveCount(0)
    }
    await card
      .getByRole('button', { name: message('studio_more_actions').replace('{title}', title) })
      .click()
    await page.getByRole('menuitem', { name: message('studio_delete') }).click()
    const confirm = page.getByRole('alertdialog', { name: message('studio_delete_title') })
    await expect(confirm).toBeVisible()
    await shoot(page, 'works-delete-confirm', ['desktop'])
    await confirm
      .getByRole('button', { name: message('studio_delete_confirm'), exact: true })
      .click()
    await expect(card).toHaveCount(0)
    await expect(
      page.getByRole('heading', { name: message('studio_works_empty_title') }),
    ).toBeVisible()
    await shoot(page, 'works-empty')
    const check = fixtureDb()
    try {
      const [row] = await check`select deleted_at from file where id=${task.fileId}`
      expect(row?.deleted_at).not.toBeNull()
      expect(await check`select id from studio_work where file_id=${task.fileId}`).toHaveLength(0)
    } finally {
      await check.end()
    }
  } finally {
    await db.$client.end()
  }
})
