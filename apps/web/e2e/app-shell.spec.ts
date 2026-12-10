/// <reference lib="dom" />

import { newId } from '@memewhirl/shared'
import { expect, type Page, test } from '@playwright/test'
import templateConfig from '../../../template.config.ts'
import { actor } from './billing-actions-helper.ts'
import {
  expectHeadingsWithoutSkips,
  fixtureDb,
  hydrated,
  message,
  register,
  signOutFromAccountMenu,
  simulateClientIp,
} from './fixtures.ts'
import { stubTurnstile } from './turnstile.ts'

// 工作台侧边栏（openspec add-ui-design-system tasks 8.3）：两种 App 布局、折叠持久化、移动抽屉与 390px 无横向滚动。
// 布局取自 template.config.ts 的 ui.appLayout，构建期决定；两种布局分别在对应配置下运行本文件。

const sidebar = templateConfig.ui.appLayout === 'sidebar'
const locales: readonly string[] = templateConfig.i18n.locales

async function registerUser(page: Page) {
  await simulateClientIp(page)
  await stubTurnstile(page)
  const key = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  await register(page, `shell-${key}@example.com`, 'Shell Tester')
}

async function newUser(page: Page) {
  await registerUser(page)
  // 等待水合完成，侧边栏按钮的点击才会生效
  await page.waitForLoadState('networkidle')
  return page.url()
}

const shell = (page: Page) => page.locator('[data-slot="sidebar"]')
const multiTenant = templateConfig.tenancy.multiTenant
const nav = (page: Page) =>
  page.getByRole('navigation', {
    name: message(multiTenant ? 'app_shell_nav_label' : 'app_my_account'),
  })

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
}

/** 打开每页后断言：按角色只有一个 h1、文字正确，可见标题层级不跳级（设计规范 §3.2） */
async function expectSingleH1(page: Page, pages: { path: string; h1: string; status?: number }[]) {
  for (const { path, h1, status = 200 } of pages) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(status)
    await hydrated(page)
    await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(h1)
    await expectHeadingsWithoutSkips(page)
  }
}

test.describe('sidebar 布局', () => {
  test.skip(!sidebar, 'ui.appLayout 不是 sidebar')

  test('普通账户首页、视频、生成记录、账单和账户设置的可见与读屏文字不含空间类型', async ({
    page,
  }) => {
    test.skip(multiTenant, '多租户模式需要显示空间')
    test.setTimeout(180_000)
    const home = (await newUser(page)).replace(/\/$/, '')
    const pages: [string, string][] = [
      [home, message('app_shell_nav_home')],
      ['/account', message('account_title')],
    ]
    if (templateConfig.plugins.studio)
      pages.push([`${home}/studio/works`, message('studio_my_works')])
    if (templateConfig.plugins.media) pages.push([`${home}/tasks`, message('media_tasks_title')])
    if (templateConfig.billing.enabled)
      pages.push([`${home}/billing`, message('billing_page_title')])
    for (const [path, heading] of pages) {
      expect((await page.goto(path))?.status()).toBe(200)
      await hydrated(page)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
      const accessible = await page.locator('body').ariaSnapshot()
      expect(accessible, path).not.toMatch(
        /\b(?:workspaces?|teams?|personal workspace|media tasks)\b|["']Personal["']/i,
      )
    }

    expect((await page.goto('/app/missing-account-page'))?.status()).toBe(404)
    await expect(
      page.getByRole('heading', { name: message('marketing_not_found_title') }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: message('app_back_to_account') })).toHaveAttribute(
      'href',
      '/app',
    )
  })

  test('分组导航、当前项高亮与折叠状态刷新后保持', async ({ page }) => {
    // 注册加三次整页加载（含两次刷新），dev server 在并行负载下单页可达十秒，30 秒默认时限不够
    test.slow()
    await page.setViewportSize({ width: 1440, height: 900 })
    const home = await newUser(page)
    const workspaceNav = nav(page)
    await expect(workspaceNav.getByText('Tools', { exact: true })).toBeVisible()
    await expect(workspaceNav.getByText('Settings', { exact: true })).toBeVisible()
    await expect(
      workspaceNav.getByRole('link', { name: message('app_shell_nav_home') }),
    ).toHaveAttribute('aria-current', 'page')
    if (multiTenant) await expect(page.getByTestId('workspace-name')).toHaveText('Personal')
    else await expect(page.getByTestId('workspace-name')).toHaveCount(0)
    await expect(page.getByTestId('current-user')).toContainText('Shell Tester')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(message('app_shell_nav_home'))
    // 还没有任何通知时不渲染通知块
    await expect(page.getByTestId('notification-unread')).toHaveCount(0)
    // 底部升级与账户入口
    await expect(page.getByRole('link', { name: message('app_shell_upgrade_cta') })).toBeVisible()
    await expect(
      page.getByRole('button', {
        name: message('app_shell_account_menu').replace('{name}', 'Shell Tester'),
      }),
    ).toBeVisible()

    await workspaceNav.getByRole('link', { name: message('app_usage') }).click()
    await expect(page).toHaveURL(/\/usage$/)
    await expect(workspaceNav.getByRole('link', { name: message('app_usage') })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(
      workspaceNav.getByRole('link', { name: message('app_shell_nav_home') }),
    ).not.toHaveAttribute('aria-current', 'page')
    // 顶部条标题即页面唯一的 h1，正文不再重复「Credit usage」标题
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(message('app_usage'))
    await expect(page.getByRole('heading', { name: 'Credit usage' })).toHaveCount(0)

    // 内容区：surface-2 圆角面板，与侧边栏之间 8px 外边距
    const inset = page.locator('[data-slot="sidebar-inset"]')
    const [panel, rail] = await Promise.all([inset.boundingBox(), shell(page).boundingBox()])
    expect(panel?.y).toBe(8)
    expect(Math.round(panel?.x ?? 0)).toBe(Math.round((rail?.width ?? 0) + (rail?.x ?? 0)))

    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(shell(page)).toHaveAttribute('data-state', 'collapsed')
    await expect.poll(async () => (await shell(page).boundingBox())?.width).toBe(64)
    // 收起后名称只给读屏，底部升级入口变为图标
    await expect(page.getByRole('link', { name: message('app_shell_upgrade_title') })).toBeVisible()
    await expect(page.getByRole('link', { name: message('app_shell_upgrade_cta') })).toBeHidden()

    // 服务端首屏即按 cookie 输出收起状态（不依赖客户端修正）
    const html = await (await page.request.get(home)).text()
    expect(html).toMatch(/data-slot="sidebar"[^>]*data-state="collapsed"/)
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(shell(page)).toHaveAttribute('data-state', 'collapsed')
    await expect.poll(async () => (await shell(page).boundingBox())?.width).toBe(64)

    await page.getByRole('button', { name: 'Expand sidebar' }).first().click()
    await expect(shell(page)).toHaveAttribute('data-state', 'expanded')
    await page.reload()
    await expect(shell(page)).toHaveAttribute('data-state', 'expanded')
    await expect.poll(async () => (await shell(page).boundingBox())?.width).toBe(248)

    // 打印只输出正文：侧边栏与顶部条隐藏，面板去掉外边距
    await page.emulateMedia({ media: 'print' })
    await expect(shell(page)).toBeHidden()
    await expect(page.getByTestId('app-page-title')).toBeHidden()
    expect((await page.locator('[data-slot="sidebar-inset"]').boundingBox())?.x).toBe(0)
    await page.emulateMedia({ media: 'screen' })
  })

  test('390px：抽屉打开、选择条目后关闭并把焦点还给菜单按钮，无横向滚动', async ({ page }) => {
    // 窄屏下直接注册，注册页提交也在回归范围内。本用例要整页加载注册页与 4 个应用页，
    // dev server 按模块逐个提供源码，并行负载下单页加载与水合可达数秒，30 秒默认时限不够
    test.slow()
    await page.setViewportSize({ width: 390, height: 844 })
    await registerUser(page)
    const menu = page.getByRole('button', { name: 'Open navigation' })
    // 移动端判定在水合后的 effect 中生效，此后菜单按钮才声明弹出抽屉对话框；之前的点击会落在
    // 尚未水合的按钮上而无效。networkidle 只代表网络空闲，不代表水合完成，不能作为点击前的等待条件
    const hydrated = () =>
      expect(menu).toHaveAttribute('aria-haspopup', 'dialog', { timeout: 30_000 })
    await hydrated()
    await expect(shell(page)).toBeHidden()
    await noHorizontalScroll(page)

    await menu.click()
    const drawer = page.getByRole('dialog', { name: 'Navigation' })
    await expect(drawer).toBeVisible()
    if (multiTenant) await expect(drawer.getByTestId('workspace-name')).toHaveText('Personal')
    else
      await expect(
        drawer.getByRole('navigation', { name: message('app_my_account') }),
      ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(menu).toBeFocused()

    await menu.click()
    await expect(drawer).toBeVisible()
    await drawer.getByRole('link', { name: message('app_usage') }).click()
    await expect(page).toHaveURL(/\/usage$/)
    await expect(drawer).toBeHidden()
    await expect(menu).toBeFocused()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(message('app_usage'))
    await noHorizontalScroll(page)

    const base = page.url().replace(/\/usage$/, '')
    const paths: (readonly [string, string])[] = [['billing', message('billing_page_title')]]
    if (templateConfig.ai.text.enabled) paths.push(['chat', 'Chat'])
    for (const [path, title] of paths) {
      await page.goto(`${base}/${path}`)
      // dev 页面会继续发起请求，不等 networkidle：等目标页标题与水合信号即可
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      await hydrated()
      await expect(page.locator('[data-slot="sidebar-inset"]')).toBeVisible()
      await noHorizontalScroll(page)
    }
  })

  // shellTitle: 'mobile'（设计稿 agents/ListMobile.dc.html）：手机宽度标题在顶部条，桌面由正文页头承担；
  // 两个 h1 都在 DOM 中，任一宽度下按角色只能查到一个
  test('agents 列表：手机宽度唯一的 h1 在顶部条，桌面宽度唯一的 h1 在正文', async ({ page }) => {
    test.skip(!templateConfig.plugins.agents, 'agents 插件未启用')
    test.slow()
    const base = await newUser(page)
    await page.goto(`${base.replace(/\/$/, '')}/agents`)
    const bar = page.locator('header')
    const h1 = page.getByRole('heading', { level: 1 })

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(h1).toHaveCount(1)
    await expect(bar.getByRole('heading', { level: 1 })).toHaveText('Agents')
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveCount(0)

    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(h1).toHaveCount(1)
    await expect(bar.getByRole('heading', { level: 1 })).toHaveCount(0)
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Agents')
  })

  test('顶部条不出标题的页面（shellTitle: false）：正文的 h1 是唯一的页面标题', async ({
    page,
  }) => {
    test.skip(
      !templateConfig.ai.text.enabled && !templateConfig.plugins.agents,
      '文字对话与 agents 都关闭时没有 shellTitle: false 的页面',
    )
    test.slow()
    const base = (await newUser(page)).replace(/\/$/, '')
    const missing = newId()
    const pages: { path: string; h1: string; status?: number }[] = []
    if (templateConfig.ai.text.enabled)
      pages.push(
        { path: `${base}/chat/${missing}`, h1: 'Conversation not found', status: 404 },
        // 临时上下文页：没有令牌即令牌无效状态
        { path: `${base}/chat/context`, h1: 'Chat about this result' },
      )
    if (templateConfig.plugins.agents)
      pages.push({ path: `${base}/agents/${missing}`, h1: 'Conversation not found', status: 404 })
    await expectSingleH1(page, pages)
    await expect(page.locator('header').getByRole('heading', { level: 1 })).toHaveCount(0)
  })

  test('没有导航项的子页面：顶部条标题由服务端输出，禁用脚本与非默认语言下也正确', async ({
    page,
    browser,
    baseURL,
  }) => {
    test.slow()
    await simulateClientIp(page)
    await stubTurnstile(page)
    const email = `shell-title-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`
    await register(page, email, 'Shell Tester')
    const { userId, workspaceId, slug } = await actor(email)
    const pages: { path: string; en: string; zh?: string }[] = []
    if (templateConfig.billing.enabled)
      pages.push({
        path: `/app/${slug}/billing-return?provider=stripe`,
        en: message('billing_return_title', 'en'),
        zh: message('billing_return_title', 'zh'),
      })
    if (templateConfig.plugins.media) {
      // 任务详情的首屏只需要一条属于本空间的任务行
      const taskId = newId()
      const sql = fixtureDb()
      try {
        await sql`insert into ai_task (id,workspace_id,user_id,kind,model_key,pricing,status,input,
          provider,provider_request_key,deadline_at,finished_at)
          values (${taskId},${workspaceId},${userId},'image','e2e-shell-title',
            ${sql.json({ mode: 'per_call', credits: 2 })},'canceled',${sql.json({ params: {} })},
            'workers-ai',${taskId},now()+interval '2 hours',now())`
      } finally {
        await sql.end()
      }
      pages.push({ path: `/app/${slug}/tasks/${taskId}`, en: 'Task details', zh: '任务详情' })
    }
    test.skip(pages.length === 0, '计费与媒体插件都未启用')

    // 禁用脚本：页面只有服务端输出，没有水合与 AppShellBar
    const withoutScript = async (check: (noScript: Page) => Promise<void>) => {
      const context = await browser.newContext({
        ...(baseURL ? { baseURL } : {}),
        javaScriptEnabled: false,
        storageState: await page.context().storageState(),
      })
      try {
        await check(await context.newPage())
      } finally {
        await context.close()
      }
    }
    await withoutScript(async (noScript) => {
      for (const { path, en } of pages) {
        const response = await noScript.goto(path)
        expect(response?.status()).toBe(200)
        await expect(noScript.getByRole('heading', { level: 1 })).toHaveText(en)
        // staticData.shellPageTitle 只在路由定义上，不进入服务端脱水数据
        expect(await response?.text()).not.toContain('shellPageTitle')
      }
    })

    // 非默认语言：在顶部条切换语言（写入账号语言），服务端按该语言输出标题
    if (!templateConfig.i18n.enabled || !locales.includes('zh')) return
    const language = page.getByRole('button', { name: 'Language', exact: true }).first()
    await expect(language).toBeEnabled({ timeout: 30_000 })
    await language.click()
    await page.getByRole('menuitem', { name: '中文', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
    await withoutScript(async (noScript) => {
      for (const { path, zh } of pages) {
        if (!zh) continue
        await noScript.goto(path)
        await expect(noScript.locator('html')).toHaveAttribute('lang', 'zh')
        await expect(noScript.getByRole('heading', { level: 1 })).toHaveText(zh)
      }
    })
  })
})

test.describe('topbar 布局', () => {
  test.skip(sidebar, 'ui.appLayout 不是 topbar')

  test('沿用原有顶部布局，没有侧边栏', async ({ page }) => {
    await newUser(page)
    await expect(page.getByTestId('workspace-name')).toHaveText(
      multiTenant ? 'Personal' : message('app_my_account'),
    )
    await expect(page.getByTestId('current-user')).toContainText('Shell Tester')
    await expect(shell(page)).toHaveCount(0)
    await page.getByRole('link', { name: message('app_usage') }).click()
    await expect(page).toHaveURL(/\/usage$/)
    await expect(page.getByTestId('workspace-name')).toHaveText(
      multiTenant ? 'Personal' : message('app_my_account'),
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await noHorizontalScroll(page)
  })

  test('右上角个人菜单可退出登录（手机宽度）：Cookie 清除，旧会话被拒', async ({ page }) => {
    await newUser(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await noHorizontalScroll(page)
    await signOutFromAccountMenu(page, 'Shell Tester')
    await page.goto('/app')
    await expect(page).toHaveURL(/\/login/)
  })

  test('390px 下长且不含空格的团队名截断，个人菜单仍在屏幕内可点开', async ({ page }) => {
    await simulateClientIp(page)
    await stubTurnstile(page)
    const email = `shell-long-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`
    await register(page, email, 'Shell Tester')
    const { userId } = await actor(email)
    const workspaceId = newId()
    const slug = `long-${workspaceId}`
    const sql = fixtureDb()
    try {
      await sql`insert into organization (id,name,slug) values (${workspaceId},${'Teamname'.repeat(12)},${slug})`
      await sql`insert into member (id,organization_id,user_id,role) values (${newId()},${workspaceId},${userId},'owner')`
    } finally {
      await sql.end()
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/app/${slug}`)
    await hydrated(page)
    await noHorizontalScroll(page)
    const account = page.getByRole('button', {
      name: message('app_shell_account_menu').replace('{name}', 'Shell Tester'),
      exact: true,
    })
    await expect(account).toBeInViewport({ ratio: 1 })
    await account.click()
    await expect(
      page.getByRole('menuitem', { name: message('app_shell_sign_out'), exact: true }),
    ).toBeVisible()
  })

  // 顶部布局没有顶部条标题：每页由正文渲染唯一的 h1（设计规范 §3.2、§6）
  test('每页只有一个 h1，标题层级不跳级', async ({ page }) => {
    test.setTimeout(240_000)
    await simulateClientIp(page)
    await stubTurnstile(page)
    const email = `shell-h1-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`
    await register(page, email, 'Shell Tester')
    const { userId, workspaceId, slug } = await actor(email)
    const base = `/app/${slug}`
    const missing = newId()
    const pages: { path: string; h1: string; status?: number }[] = [
      { path: base, h1: message('app_shell_nav_home') },
      {
        path: `/app/no-such-space-${missing}`,
        h1: multiTenant ? message('app_workspace_not_found') : message('marketing_not_found_title'),
        status: 404,
      },
    ]
    if (templateConfig.ai.text.enabled)
      pages.push(
        { path: `${base}/chat`, h1: 'Chats' },
        { path: `${base}/chat/${missing}`, h1: 'Conversation not found', status: 404 },
        { path: `${base}/chat/context`, h1: 'Chat about this result' },
      )
    if (templateConfig.billing.enabled)
      pages.push(
        { path: `${base}/billing-return?provider=stripe`, h1: message('billing_return_title') },
        {
          path: `${base}/billing-return?provider=stripe&canceled=true`,
          h1: message('billing_return_title'),
        },
      )
    const sql = fixtureDb()
    try {
      if (templateConfig.plugins.media) {
        const taskId = newId()
        await sql`insert into ai_task (id,workspace_id,user_id,kind,model_key,pricing,status,input,
          provider,provider_request_key,deadline_at,finished_at)
          values (${taskId},${workspaceId},${userId},'image','e2e-shell-h1',
            ${sql.json({ mode: 'per_call', credits: 2 })},'canceled',${sql.json({ params: {} })},
            'workers-ai',${taskId},now()+interval '2 hours',now())`
        pages.push(
          { path: `${base}/tasks`, h1: message('media_tasks_title') },
          { path: `${base}/tasks/${taskId}`, h1: 'Task details' },
          { path: `${base}/tasks/${missing}`, h1: 'Task not found', status: 404 },
        )
      }
      if (templateConfig.plugins.agents) {
        const conversationId = newId()
        await sql`insert into ai_conversation (id, workspace_id, user_id, title, model_key, kind, agent_id)
          values (${conversationId}, ${workspaceId}, ${userId}, 'Research assistant run',
            'e2e-shell-h1', 'agent', 'assistant')`
        pages.push(
          { path: `${base}/agents/${conversationId}`, h1: 'Research assistant run' },
          { path: `${base}/agents/${missing}`, h1: 'Conversation not found', status: 404 },
        )
      }
    } finally {
      await sql.end()
    }
    if (templateConfig.plugins.studio)
      pages.push({ path: `${base}/studio/works`, h1: message('studio_my_works') })
    await expectSingleH1(page, pages)
  })
})
