import { expect, test } from '@playwright/test'
import templateConfig from '../../../template.config.ts'
import { hasLanding, landingMemes, memePage, memes } from '../src/features/memes/config.ts'
import { memePageHref, memePath } from '../src/features/memes/layout.ts'
import { getQueueCopy } from '../src/features/memes/queue-copy.ts'
import { gotoPricingReady, hydrated, message } from './fixtures.ts'
import { defaultLocale, otherLocales, urlPrefix } from './locales.ts'
import { stubTurnstile } from './turnstile.ts'

// 营销站（openspec add-marketing-i18n-seo tasks.md 3.1、3.3、3.4、3.5）：首页区块、博客、法律页与文档站，
// 默认语言与其他语言路径都可访问。数据库停止时的访问与草稿的生产构建检查见 PR 说明与 scripts/content.test.ts。
for (const lang of [defaultLocale, ...otherLocales]) {
  const prefix = urlPrefix(lang)

  test(`首页各区块（${lang}）`, async ({ page }) => {
    const response = await page.goto(prefix || '/')
    expect(response?.status()).toBe(200)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const choices = page.getByRole('region', { name: message('memes_pick_title') })
    await expect(choices.getByRole('listitem')).toHaveCount(memes.length)
    // 全部梗都有卡片；预置动作的卡片链到宿主落地页里的区块
    for (const meme of memes) {
      await expect(choices.getByRole('link', { name: new RegExp(meme.name) })).toHaveAttribute(
        'href',
        `${prefix}${memePageHref(memePage(meme))}`,
      )
    }
    const examples = page.locator('main video')
    await expect(examples).toHaveCount(Math.min(memes.length, 2))
    await expect(page.locator('#steps li')).toHaveCount(templateConfig.marketing.steps.length)
    await expect(page.locator(`footer a[href="${prefix}/legal/refund"]`)).toBeVisible()
    // 375、360 是常见窄屏；1024、1100 是首屏两列的最窄桌面宽度，小示例卡仍须 240（设计师第 2 轮）
    for (const width of [360, 375, 390, 1024, 1100, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const example of await examples.all()) {
        await expect
          .poll(() => example.evaluate((video: HTMLVideoElement) => video.videoWidth))
          .toBeGreaterThan(0)
        await expect(example).toHaveCSS('object-fit', 'cover')
        const size = await example.evaluate((video: HTMLVideoElement) => {
          const frame = video.parentElement as HTMLElement
          const style = getComputedStyle(frame)
          return {
            width: Number.parseFloat(style.width),
            height: Number.parseFloat(style.height),
            sourceHeight: video.videoHeight,
            sourceWidth: video.videoWidth,
            videoSize: [video.clientWidth, video.clientHeight],
            frameSize: [frame.clientWidth, frame.clientHeight],
          }
        })
        const label = `${await example.getAttribute('src')} at ${width}px`
        expect(size.videoSize, label).toEqual(size.frameSize)
        // 容器尺寸可能因像素取整产生不足 1px 的误差。
        expect(
          Math.abs(size.height - (size.width * size.sourceHeight) / size.sourceWidth),
          label,
        ).toBeLessThan(1)
      }
      const bounds = await choices.locator('ul').boundingBox()
      if (width === 390 || width === 1440) expect(bounds?.x).toBe(width === 390 ? 16 : 80)
      // 手机上首屏小卡只留 AI 标注、不显示梗名标签；桌面两个都在
      const [hero] = await examples.evaluateAll((videos) =>
        videos
          .map((video) => video.parentElement as HTMLElement)
          .filter((frame) => !frame.className.includes('outline'))
          .map((frame) =>
            [...frame.querySelectorAll('span')]
              .filter((span) => span.getClientRects().length > 0)
              .map((span) => span.textContent?.trim()),
          ),
      )
      expect(hero, `small hero tile labels at ${width}px`).toEqual(
        width < 768
          ? [message('memes_ai_generated')]
          : [message('memes_ai_generated'), memes[1]?.name],
      )
      if (width >= 1024) {
        const tiles = await examples.evaluateAll((videos) =>
          videos.map((video) => (video.parentElement as HTMLElement).getBoundingClientRect().width),
        )
        expect(Math.min(...tiles), `hero tiles at ${width}px`).toBeGreaterThanOrEqual(239.5)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  })

  test(`导航列出每个有落地页的梗，生成页可选全部梗（${lang}）`, async ({ page }) => {
    await page.goto(prefix || '/')
    const nav = page.getByRole('navigation', {
      name: message('marketing_nav_label', lang),
      exact: true,
    })
    for (const meme of landingMemes)
      await expect(nav.locator(`a[href="${prefix}${memePath(meme.slug)}"]`)).toHaveCount(1)
    for (const meme of memes.filter((item) => !hasLanding(item)))
      await expect(nav.locator(`a[href*="${meme.id}"]`)).toHaveCount(0)
    const last = memes[memes.length - 1]
    if (!last) throw new Error('梗配置为空')
    await page.goto(`${prefix}/create?meme=${last.id}`)
    const picker = page.getByRole('group', { name: message('memes_meme', lang) })
    await expect(picker.getByRole('radio')).toHaveCount(memes.length)
    await expect(picker.getByRole('radio', { name: last.name })).toBeChecked()
  })

  // 菜单与桌面导航在 1280 切换（五个梗的导航在更窄时会折行）：768、1279 走菜单，1280 起显示桌面导航
  for (const width of [768, 1279]) {
    test(`${width} 宽用菜单：能点最后一个梗和账户入口（${lang}）`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      const last = landingMemes[landingMemes.length - 1]
      if (!last) throw new Error('没有有落地页的梗')
      const open = () => page.getByLabel(message('memes_menu_open', lang), { exact: true })
      const menu = page.getByRole('navigation', { name: message('memes_menu_title', lang) })
      await page.goto(prefix || '/')
      await hydrated(page)
      await expect(
        page.getByRole('navigation', { name: message('marketing_nav_label', lang), exact: true }),
      ).toBeHidden()
      await open().click()
      await menu.locator(`a[href="${prefix}${memePath(last.slug)}"]`).click()
      await expect(page).toHaveURL(`${prefix}${memePath(last.slug)}`)
      // 地址先变、梗页组件后渲染（dev 冷启动时分包编译慢）：等梗页的面包屑出现再开菜单，
      // 否则点开的是首页那份页头，梗页渲染后它被换掉，菜单收起、Sign in 脱离 DOM
      await expect(page.locator('nav[data-slot="breadcrumb"]')).toBeVisible()
      await hydrated(page)
      await open().click()
      await page.getByRole('link', { name: message('marketing_nav_sign_in', lang) }).click()
      await expect(page).toHaveURL(new RegExp(`${prefix}/login`))
    })
  }

  test(`1280 宽显示桌面导航且不折行，不显示菜单按钮（${lang}）`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(prefix || '/')
    await hydrated(page)
    const nav = page.getByRole('navigation', {
      name: message('marketing_nav_label', lang),
      exact: true,
    })
    await expect(nav).toBeVisible()
    for (const meme of landingMemes)
      await expect(nav.locator(`a[href="${prefix}${memePath(meme.slug)}"]`)).toBeVisible()
    // 每一项都只有一行：高度一致且不超过一行半
    const heights = await nav
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height))
    expect(Math.max(...heights)).toBeLessThan(30)
    await expect(page.getByLabel(message('memes_menu_open', lang), { exact: true })).toBeHidden()
  })

  test(`预置动作在宿主落地页的区块里（${lang}）`, async ({ page }) => {
    const hosted = memes.filter((item) => !hasLanding(item))
    test.skip(hosted.length === 0, '配置里没有预置动作')
    for (const meme of hosted) {
      const { slug, hash } = memePage(meme)
      await page.goto(`${prefix}/${slug}#${hash}`)
      const section = page.locator(`section#${hash}`)
      await expect(section.getByRole('heading', { level: 2 })).toHaveText(meme.name)
      await expect(section.locator('video')).toHaveCount(1)
      await expect(section.locator(`a[href="${prefix}/create?meme=${meme.id}"]`)).toHaveText(
        message('memes_landing_cta', lang).replace('{name}', meme.name.toLowerCase()),
      )
    }
  })

  test(`定价首屏说明一次性购买，常见问题说明排队规则（${lang}）`, async ({ page }) => {
    await gotoPricingReady(page, `${prefix}/pricing`, [100, 300, 750])
    const subtitle = page.getByRole('heading', { level: 1 }).locator('+ p')
    const copies = [
      getQueueCopy('has_valid_payment', lang),
      getQueueCopy('no_purchased_credits_in_hold', lang),
    ] as const
    const packIntro = message('pricing_page_subtitle_packs', lang)
    await expect(subtitle).toHaveText(packIntro)
    await expect(page.getByText(packIntro, { exact: true })).toHaveCount(1)
    const rule = page
      .getByText(copies[0], { exact: true })
      .or(page.getByText(copies[1], { exact: true }))
    await expect(rule).toHaveCount(1)
    await expect(rule).toBeVisible()
    for (const credits of [100, 300, 750]) {
      await expect(page.locator(`a[href="/app?pack=credits_${credits}"]`)).toHaveAccessibleName(
        new RegExp(String(credits)),
      )
    }
  })

  test(`博客列表、文章与标签（${lang}）`, async ({ page }) => {
    test.skip(!templateConfig.features.blog, 'features.blog 已关闭')
    await page.goto(`${prefix}/blog`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    const post = page.locator(`a[href="${prefix}/blog/welcome"]`).first()
    await expect(post).toBeVisible()
    // 定时发布的文章到期前不出现在列表
    await expect(page.locator(`a[href="${prefix}/blog/scheduled-example"]`)).toHaveCount(0)
    await post.click()
    await expect(page).toHaveURL(new RegExp(`${prefix}/blog/welcome$`))
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await page.goto(`${prefix}/blog/tags/guide`)
    await expect(page.locator(`a[href="${prefix}/blog/welcome"]`).first()).toBeVisible()
    expect((await page.goto(`${prefix}/blog/scheduled-example`))?.status()).toBe(404)
  })

  test(`法律页（${lang}）`, async ({ page }) => {
    for (const slug of ['privacy', 'terms', 'refund']) {
      const response = await page.goto(`${prefix}/legal/${slug}`)
      expect(response?.status(), slug).toBe(200)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    }
    // 退款政策说明付款规则及申请途径（tasks.md 3.5）
    const article = page.locator('article')
    await expect(article).toContainText(lang === 'zh' ? '默认不退款' : 'not automatically refunded')
    // 申请途径按界面上的实际名称写：账单页与退款区标题取自文案文件，界面改名时这里一起失败
    await expect(article).toContainText(message('billing_page_title', lang))
    await expect(article).toContainText(message('refund_section_title', lang))
    // 模板占位邮箱不公开展示，配置真实地址后才显示。
    if (/@example\./.test(templateConfig.app.supportEmail)) {
      await expect(article).not.toContainText(templateConfig.app.supportEmail)
      await expect(article).toContainText(lang === 'zh' ? '尚未配置支持邮箱' : 'not configured')
    } else await expect(article).toContainText(templateConfig.app.supportEmail)
  })

  test(`文档站按 features.docs 开关（${lang}，当前 ${templateConfig.features.docs}）`, async ({
    page,
  }) => {
    for (const path of ['/docs', '/docs/getting-started']) {
      const response = await page.goto(`${prefix}${path}`)
      expect(response?.status(), path).toBe(templateConfig.features.docs ? 200 : 404)
    }
    if (!templateConfig.features.docs) {
      await page.goto(prefix || '/')
      await expect(page.locator(`a[href="${prefix}/docs"]`)).toHaveCount(0)
      return
    }
    await page.goto(`${prefix}/docs`)
    // 搜索在客户端执行：等水合完成（主题切换按钮在水合后才可用）再输入
    await expect(
      page.locator('[data-theme-option="system"]').filter({ visible: true }),
    ).toBeEnabled()
    await page.getByRole('searchbox').fill('template.config')
    await expect(page.locator(`search a[href="${prefix}/docs/configuration"]`)).toBeVisible()
  })
}

test('投诉回执与英文条款写明下架、封号和复核的顺序及时限', async ({ page }) => {
  const policies = [
    /sexual content.*minors.*intimate images.*take.*down.*ban.*within 24 hours.*review/i,
    /copyright.*likeness.*take.*down.*within 24 to 48 hours.*review/i,
    /ban.*account.*(?:three|3) valid complaints/i,
  ]
  await page.goto('/legal/terms')
  const terms = page.locator('article')
  for (const policy of policies) await expect(terms).toContainText(policy)

  await stubTurnstile(page)
  // 本例核对顾客看到的回执。工单落库及通知由接口集成测试覆盖。
  await page.route('**/api/reports/takedown', (route) =>
    route.fulfill({ status: 201, json: { id: 'test-report' } }),
  )
  await page.goto('/report')
  await expect(page.getByText(message('memes_report_intro'))).toBeVisible()
  await expect(page.getByRole('button', { name: message('memes_report_submit') })).toBeEnabled()
  const category = page.getByRole('radio', {
    name: message('memes_report_type_copyright'),
    exact: true,
  })
  const widths = await category.evaluate((row) => ({
    row: row.clientWidth,
    field: row.parentElement?.parentElement?.clientWidth,
  }))
  expect(widths.row).toBe(widths.field)
  const row = await category.boundingBox()
  if (!row) throw new Error('Report category row is not visible')
  await category.click({ position: { x: row.width - 4, y: row.height / 2 } })
  await expect(category).toHaveAttribute('aria-checked', 'true')
  await page
    .getByLabel(message('memes_report_description'))
    .fill('My illustration was used without permission.')
  await page.getByLabel(message('memes_report_email')).fill('reporter@example.test')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: message('memes_report_submit') }).click()
  const receipt = page.getByRole('status').filter({ hasText: message('memes_report_done_title') })
  for (const policy of policies) await expect(receipt).toContainText(policy)
})
