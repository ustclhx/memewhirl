import { readFileSync } from 'node:fs'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { signInDestination } from '../auth/auth-client.ts'
import { isPrerenderedPath } from '../marketing/prerender.ts'
import { llmsTxt } from '../seo/crawlers.ts'
import { withMessageDescription } from '../seo/descriptions.ts'
import { ogImagePath, SITE_OG_IMAGE, staticPage } from '../seo/metadata.ts'
import { projectPages } from '../seo/pages.project.ts'
import { hasLanding, hostedMemes, landingMemes, memePage, memes } from './config.ts'
import { loadMemeContent } from './content.ts'
import { memeFaq } from './faq.ts'
import { memeGuide } from './guides.ts'
import { memeGridLayout, memePath, memePickerClass } from './layout.ts'
import { reportBody, validateReport } from './report.ts'
import { memeSeoPage } from './seo.ts'
import {
  canShareVideo,
  copyPageLink,
  prepareShareFile,
  SHARE_FILE_MAX_BYTES,
  shareVideoFile,
} from './share.ts'
import { generateAction, type MemeTaskView, selectedFormMeme, stageFromTask } from './stage.ts'
import { MEME_TERMS_VERSION } from './terms.ts'
import type { HostedMeme } from './types.ts'
import { CreateForm, type CreateFormProps } from './ui/create-view.tsx'
import { generationClosedNotice, HomeHero, homeFaq, MemeCards } from './ui/home.tsx'
import { HomeGuide, pictureTips } from './ui/home-guide.tsx'
import { MemeLanding } from './ui/landing.tsx'
import { type StageActions, StageView } from './ui/stage-view.tsx'
import { uploadMemePicture } from './upload.ts'

// 梗生成第一版页面（openspec add-meme-generator-v1 任务组 5）的纯逻辑：版式、舞台状态、分享、落地页清单、投诉校验

describe('Pick a meme 版式按卡片数决定', () => {
  it('两张两列 16:9，三张三列 4:3，四张平板两列、宽桌面四列，五张起三列，手机始终一列', () => {
    expect(memeGridLayout(2)).toMatchObject({ columns: 2, imageClass: 'aspect-video' })
    expect(memeGridLayout(2).gridClass).toBe('grid-cols-1 md:grid-cols-2')
    expect(memeGridLayout(3)).toMatchObject({ columns: 3, imageClass: 'aspect-4/3' })
    expect(memeGridLayout(3).gridClass).toBe('grid-cols-1 md:grid-cols-3')
    expect(memeGridLayout(4)).toMatchObject({ columns: 4, imageClass: 'aspect-4/3' })
    expect(memeGridLayout(4).gridClass).toBe('grid-cols-1 md:grid-cols-2 xl:grid-cols-4')
    expect(memeGridLayout(5).columns).toBe(3)
    expect(memeGridLayout(1).gridClass).toBe('grid-cols-1 md:grid-cols-2')
  })

  it('生成页梗选项：三个以内一行，四个两行两列，五个起手机每行两个、更宽每行三个', () => {
    expect(memePickerClass(2)).toBe('grid-cols-2')
    expect(memePickerClass(3)).toBe('grid-cols-3')
    expect(memePickerClass(4)).toBe('grid-cols-2')
    expect(memePickerClass(5)).toBe('grid-cols-2 sm:grid-cols-3')
  })
})

const task = (patch: Partial<MemeTaskView>): MemeTaskView => ({
  status: 'queued',
  memeId: 'dance',
  aheadCount: null,
  etaSeconds: null,
  picture: null,
  video: null,
  error: null,
  ...patch,
})

describe('舞台状态由 getMemeTask 推出', () => {
  it('生成舞台只显示本任务的输入图，缺图时进度仍在', () => {
    const meme = memes[0]
    if (!meme) throw new Error('missing meme')
    const render = (picture: string | null) =>
      renderToString(
        <StageView
          stage={{ kind: 'generating', etaSeconds: null }}
          meme={meme}
          picture={picture}
          queueRule={null}
          actions={{
            shareMode: 'link',
            shareFeedback: 'idle',
            onShare: vi.fn(),
            onMakeAnother: vi.fn(),
            onTryAgain: vi.fn(),
          }}
        />,
      )
    const src = '/api/files/picture?workspaceId=w'
    expect(render(src)).toContain(`src="${src}"`)
    expect(render(null)).not.toContain('<img')
    expect(render(null)).toContain('role="progressbar"')
  })

  it('单参数任务链接的标题和表单沿用 Hug，用户明确重选可切换到 Dance', () => {
    const hug = task({ memeId: 'hug' })
    expect(selectedFormMeme(undefined, hug)).toMatchObject({
      id: 'hug',
      landing: { title: 'AI Hug Generator' },
    })
    expect(selectedFormMeme('dance', hug).id).toBe('dance')
  })

  it('没有任务时显示示例', () => {
    expect(stageFromTask(null)).toEqual({ kind: 'idle' })
  })

  it('免费排队且前面有人时显示人数；为 0 时直接显示生成中', () => {
    expect(stageFromTask(task({ aheadCount: 3 }))).toEqual({ kind: 'queued', ahead: 3 })
    expect(stageFromTask(task({ aheadCount: 0, etaSeconds: 40 }))).toEqual({
      kind: 'generating',
      etaSeconds: 40,
    })
  })

  it('aheadCount 为 null 的排队任务在优先队，不显示排队数字', () => {
    expect(stageFromTask(task({ aheadCount: null }))).toEqual({ kind: 'priority' })
  })

  it('运行中没有可靠估计时不给秒数', () => {
    expect(stageFromTask(task({ status: 'running' }))).toEqual({
      kind: 'generating',
      etaSeconds: null,
    })
  })

  it('成功有视频显示结果；成功却没有视频按失败处理', () => {
    expect(
      stageFromTask(
        task({
          status: 'succeeded',
          video: { fileId: 'f', downloadUrl: '/api/files/f?workspaceId=w' },
        }),
      ),
    ).toEqual({ kind: 'result', downloadUrl: '/api/files/f?workspaceId=w' })
    expect(stageFromTask(task({ status: 'succeeded' }))).toMatchObject({ kind: 'failed' })
  })

  it('失败与取消带上错误码和是否退分', () => {
    expect(
      stageFromTask(
        task({ status: 'failed', error: { code: 'MEME_QUEUE_TIMEOUT', refunded: true } }),
      ),
    ).toEqual({ kind: 'failed', code: 'MEME_QUEUE_TIMEOUT', refunded: true })
    expect(stageFromTask(task({ status: 'canceled' }))).toEqual({
      kind: 'failed',
      code: 'MEDIA_FAILED',
      refunded: false,
    })
  })
})

describe('主按钮', () => {
  const base = {
    signedIn: true,
    balance: 20,
    credits: 8,
    uploaded: true,
    busy: false,
    insufficient: false,
  }
  it('未登录、积分不足、未上传各自不同', () => {
    expect(generateAction({ ...base, signedIn: false })).toEqual({ kind: 'sign-in' })
    expect(generateAction({ ...base, balance: 7 })).toEqual({ kind: 'get-credits' })
    expect(generateAction({ ...base, insufficient: true })).toEqual({ kind: 'get-credits' })
    expect(generateAction({ ...base, uploaded: false })).toEqual({
      kind: 'generate',
      disabled: true,
    })
    expect(generateAction({ ...base, busy: true })).toEqual({ kind: 'generate', disabled: true })
    expect(generateAction(base)).toEqual({ kind: 'generate', disabled: false })
  })

  it('登录后恢复带可选梗的合法任务链接，只接受已知梗和单个任务编号', () => {
    const id = '019baca0-1234-7567-89ab-0123456789ab'
    const dest = (path: string) =>
      signInDestination(new URLSearchParams({ redirect: path }).toString())
    for (const path of [
      '/create',
      '/create?meme=hug',
      `/create?task=${id}`,
      `/create?meme=hug&task=${id}`,
    ]) {
      expect(dest(path)).toBe(path)
    }
    expect(dest(`/create?task=${id}&meme=dance`)).toBe(`/create?meme=dance&task=${id}`)
    for (const path of [
      'https://evil.example/create',
      '/create?meme=unknown',
      '/create?meme=hug&next=//evil',
      '/create?task=not-a-uuid',
      `/create?task=${id}&task=${id}`,
      `/create?meme=hug&meme=dance&task=${id}`,
    ])
      expect(dest(path), path).toBe('/app')
  })
})

describe('结果页分享', () => {
  const file = (type: string, size: number) => {
    const value = new File([], 'meme.mp4', { type })
    Object.defineProperty(value, 'size', { value: size })
    return value
  }

  it('按实际附件判断；设备拒绝、没有接口或抛出异常时回退', () => {
    const video = file('video/mp4', 1024)
    expect(canShareVideo({ canShare: ({ files }) => files?.[0] === video }, video)).toBe(true)
    expect(canShareVideo({ canShare: () => false }, video)).toBe(false)
    expect(canShareVideo(undefined, video)).toBe(false)
    expect(
      canShareVideo(
        {
          canShare: () => {
            throw new Error('denied')
          },
        },
        video,
      ),
    ).toBe(false)
  })

  it('只发 mp4 且不超过 50MB 的视频', () => {
    const nav = { canShare: () => true }
    expect(canShareVideo(nav, file('video/mp4', SHARE_FILE_MAX_BYTES))).toBe(true)
    expect(canShareVideo(nav, file('video/webm', 1024))).toBe(false)
    expect(canShareVideo(nav, file('video/mp4', SHARE_FILE_MAX_BYTES + 1))).toBe(false)
  })

  it('真实 H.264 示例可作为附件，同一 MP4 容器有其他编码、超限或设备拒绝该附件时回退', async () => {
    const bytes = readFileSync(new URL('../../../public/memes/hug/example.mp4', import.meta.url))
    const request = (body: Uint8Array<ArrayBuffer>, length?: number) =>
      new Response(body, {
        headers: {
          'content-type': 'video/mp4',
          ...(length === undefined ? {} : { 'content-length': String(length) }),
        },
      })
    const fetchFile = vi.spyOn(globalThis, 'fetch')
    const prepare = (supported: boolean) =>
      prepareShareFile(
        '/private-output',
        'hug',
        {
          canShare: ({ files }) => supported && files?.[0]?.name === 'memewhirl-hug.mp4',
        },
        new AbortController().signal,
      )
    try {
      fetchFile.mockResolvedValueOnce(request(bytes))
      expect(await prepare(true)).toMatchObject({ size: bytes.length, type: 'video/mp4' })
      fetchFile.mockResolvedValueOnce(request(bytes))
      expect(await prepare(false)).toBeNull()
      fetchFile.mockResolvedValueOnce(request(bytes, SHARE_FILE_MAX_BYTES + 1))
      expect(await prepare(true)).toBeNull()
      const differentCodec = Buffer.from(
        Buffer.from(bytes).toString('latin1').replaceAll('avc1', 'hvc1'),
        'latin1',
      )
      fetchFile.mockResolvedValueOnce(request(differentCodec))
      expect(await prepare(true)).toBeNull()
    } finally {
      fetchFile.mockRestore()
    }
  })

  it('分享视频文件本身，附上文字和本梗页面地址；用户取消不算失败', async () => {
    const share = vi.fn(async () => {})
    const video = file('video/mp4', 10)
    await expect(
      shareVideoFile({ share }, video, 'https://memewhirl.com/ai-dance-generator'),
    ).resolves.toBe('shared')
    expect(share).toHaveBeenCalledWith({
      files: [video],
      text: 'Made with MemeWhirl https://memewhirl.com/ai-dance-generator',
    })
    const cancel = async () => {
      throw new DOMException('cancelled', 'AbortError')
    }
    await expect(shareVideoFile({ share: cancel }, video, 'x')).resolves.toBe('cancelled')
    await expect(
      shareVideoFile({ share: async () => Promise.reject(new Error('x')) }, video, 'x'),
    ).resolves.toBe('failed')
  })

  it('复制成功显示 Copied，失败显示 Couldn’t copy', async () => {
    await expect(copyPageLink({ writeText: async () => {} }, 'u')).resolves.toBe('copied')
    await expect(
      copyPageLink({ writeText: async () => Promise.reject(new Error('no')) }, 'u'),
    ).resolves.toBe('copy-failed')
    await expect(copyPageLink(undefined, 'u')).resolves.toBe('copy-failed')
  })

  it('按钮文字随模式与反馈变化', () => {
    const meme = memes[0]
    if (!meme) throw new Error('missing meme')
    const render = (actions: Partial<StageActions>) =>
      renderToString(
        <StageView
          stage={{ kind: 'result', downloadUrl: '/v.mp4?x=1' }}
          meme={meme}
          picture={null}
          queueRule={null}
          actions={{
            shareMode: 'link',
            shareFeedback: 'idle',
            onShare: () => {},
            onMakeAnother: () => {},
            onTryAgain: () => {},
            ...actions,
          }}
        />,
      )
    expect(render({ shareMode: 'file' })).toContain('>Share<')
    expect(render({ shareMode: 'link' })).toContain('Copy page link')
    expect(render({ shareFeedback: 'copied' })).toContain('Copied')
    expect(render({ shareFeedback: 'copy-failed' })).toContain('Couldn&#x27;t copy')
  })
})

describe('梗落地页由配置生成', () => {
  const context = { locale: 'en', defaultLocale: 'en', now: new Date() } as Parameters<
    typeof projectPages
  >[0]

  it('每个有落地页的梗一页、带专属分享图并预渲染；投诉页与其他页面用通用分享图', () => {
    const pages = projectPages(context)
    for (const meme of landingMemes) {
      const page = pages.find((item) => item.path === memePath(meme.slug))
      expect(page).toMatchObject({ title: meme.landing.title, parent: '/' })
      expect(ogImagePath({ path: memePath(meme.slug), locale: 'en' })).toBe(
        `/og/en${memePath(meme.slug)}.png`,
      )
      expect(isPrerenderedPath(memePath(meme.slug), ['en'])).toBe(true)
    }
    expect(pages.some((item) => item.path === '/report')).toBe(true)
    expect(isPrerenderedPath('/report', ['en'])).toBe(true)
    // 滑块动画页：预渲染，用自绘分享图
    expect(pages.find((item) => item.path === '/obsession-animation')).toMatchObject({
      parent: '/',
      cover: '/obsession/og.png',
    })
    expect(isPrerenderedPath('/obsession-animation', ['en'])).toBe(true)
    // Kling 成本页：同样预渲染，用原创分享图
    expect(pages.find((item) => item.path === '/kling-4-5-cost')).toMatchObject({
      parent: '/',
      cover: '/kling-cost/og.png',
    })
    expect(isPrerenderedPath('/kling-4-5-cost', ['en'])).toBe(true)
    expect(isPrerenderedPath('/create', ['en'])).toBe(false)
    expect(ogImagePath({ path: '/', locale: 'en' })).toBe(SITE_OG_IMAGE)
    expect(ogImagePath({ path: '/pricing', locale: 'en' })).toBe(SITE_OG_IMAGE)
  })

  it('首屏以下有做法、选图建议、用途和常见问题，只有一个 h1；问答与 FAQPage 同源；有正文日期', async () => {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
    const pages = projectPages(context)
    for (const meme of landingMemes) {
      const content = await loadMemeContent(meme.id)
      const guide = memeGuide(meme.id, content)
      expect(guide, `${meme.id} 缺少 guides.ts 或 content.ts 里的说明`).toBeDefined()
      const html = renderToString(
        <RouterContextProvider router={router}>
          <MemeLanding meme={meme} content={content} hosted={[]} />
        </RouterContextProvider>,
      )
      expect(html.match(/<h1[\s>]/g), meme.id).toHaveLength(1)
      for (const id of ['how-to', 'about', 'photo-tips', 'fixes', 'ideas', 'faq-title'])
        expect(html, `${meme.id} #${id}`).toContain(`id="${id}`)
      const faq = memeFaq(meme, content)
      expect(html.match(/<details/g), meme.id).toHaveLength(faq.length)
      // 按 React 的转义比较（问句里有撇号）
      for (const item of faq) expect(html).toContain(renderToString(<p>{item.q}</p>).slice(3, -4))
      const page = pages.find((item) => item.path === memePath(meme.slug))
      expect(page?.lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it('Dance、Hug、Sway、Fashion Show 与定价页的元描述走消息键，head 与 /llms.txt 运行时清单同一份；首页与 Head Bop 不变', async () => {
    // 文章类内容与本条无关，构建生成的内容集合在单测里换成空的
    vi.doMock('content-collections', () => ({
      allDocs: [],
      allGuides: [],
      allLegalPages: [],
      allPosts: [],
    }))
    onTestFinished(() => void vi.doUnmock('content-collections'))
    const { getPublicPages } = await import('../seo/pages.server.ts')
    const runtime = getPublicPages()
    const expected: Record<string, string> = {
      '/ai-dance-generator': m.memes_meta_description_dance(),
      '/ai-hug-generator': m.memes_meta_description_hug(),
      '/ai-sway-dance': m.memes_meta_description_sway(),
      '/fashion-show-ai': m.memes_meta_description_fashion_show(),
      '/pricing': m.pricing_page_meta_description(),
    }
    for (const [path, description] of Object.entries(expected)) {
      // 单独写的元描述控制在搜索结果能完整显示的长度
      expect(description.length, path).toBeGreaterThanOrEqual(120)
      expect(description.length, path).toBeLessThanOrEqual(155)
      const page = runtime.find((item) => item.path === path && item.locale === 'en')
      expect(page?.description, path).toBe(description)
      expect(llmsTxt(runtime, 'https://example.com')).toContain(`): ${description}`)
    }
    const headbop = landingMemes.find((meme) => meme.id === 'headbop')
    if (!headbop) throw new Error('缺少 Head Bop')
    const page = memeSeoPage(headbop, 'en')
    expect(withMessageDescription(page)).toBe(page)
    const home = staticPage('/', 'en')
    expect(withMessageDescription(home)).toBe(home)
  })

  it('生成步骤各页同一套按钮名，说明各写各的；Head Bop 改写的做法问答插回原位', async () => {
    const guides = await Promise.all(
      landingMemes.map(async ({ id }) => memeGuide(id, await loadMemeContent(id))),
    )
    const texts = guides.flatMap((guide) => guide?.howTo.steps.map((step) => step.text) ?? [])
    expect(new Set(texts).size).toBe(texts.length)
    const headbop = landingMemes.find((meme) => meme.id === 'headbop')
    if (!headbop) throw new Error('缺少 Head Bop')
    const questions = memeFaq(headbop).map((item) => item.q)
    const own = headbop.landing.faq.map((item) => item.q)
    expect(questions.slice(0, own.length + 1)).toEqual([
      ...own.slice(0, 3),
      m.memes_faq_headbop_howto_q(),
      ...own.slice(3),
    ])
  })
})

describe('首页首屏以下的说明', () => {
  it('每个梗都有选图一句话，常见问题与 FAQPage 同源', () => {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
    const html = renderToString(
      <RouterContextProvider router={router}>
        <HomeGuide />
      </RouterContextProvider>,
    )
    for (const meme of memes) {
      const tip = pictureTips[meme.id]
      expect(tip, `${meme.id} 缺少首页选图一句话`).toBeDefined()
      expect(html).toContain(renderToString(<p>{tip?.()}</p>).slice(3, -4))
    }
    for (const id of ['photo-tips', 'flow', 'rules', 'ideas', 'faq'])
      expect(html).toContain(`id="${id}"`)
    const faq = homeFaq()
    expect(html.match(/<details/g)).toHaveLength(faq.length)
    for (const item of faq) expect(html).toContain(renderToString(<p>{item.q}</p>).slice(3, -4))
    expect(html).not.toMatch(/<h1[\s>]/)
  })
})

describe('梗卡片图', () => {
  it('每张都有描述画面的替代文字，互不相同', () => {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
    const html = renderToString(
      <RouterContextProvider router={router}>
        <MemeCards />
      </RouterContextProvider>,
    )
    const alts = [...html.matchAll(/<img[^>]*\balt="([^"]*)"/g)].map((match) => match[1])
    expect(alts).toHaveLength(memes.length)
    expect(alts, '在 ui/home.tsx 的 cardAlts 与 messages 里给新梗补替代文字').not.toContain('')
    expect(new Set(alts).size).toBe(memes.length)
  })
})

describe('没有落地页的预置动作', () => {
  const context = { locale: 'en', defaultLocale: 'en', now: new Date() } as Parameters<
    typeof projectPages
  >[0]
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  const render = (node: React.ReactNode) =>
    renderToString(<RouterContextProvider router={router}>{node}</RouterContextProvider>)
  const [host, other] = landingMemes
  if (!host || !other) throw new Error('need two landing memes')
  // 通用行为用测试夹具验证，不依赖配置里当前有哪个预置动作
  const fixture: HostedMeme = {
    id: 'fixture-preset',
    host: host.id,
    name: 'Fixture',
    title: 'Fixture preset',
    intro: 'fixture intro',
    credits: 8,
    card: { line: 'fixture line', image: '/fixture/card.jpg' },
    example: {
      video: '/fixture/example.mp4',
      poster: '/fixture/poster.jpg',
      width: 512,
      height: 910,
    },
  }

  // 含夹具的预置动作目录：配置里暂无预置动作时，排除断言也不会遍历空列表
  const presets = [...memes, fixture].filter((item) => !hasLanding(item))

  it('预置动作不进站点地图、预渲染、分享图和相关页', () => {
    const pages = projectPages(context)
    expect(presets).toContain(fixture)
    for (const meme of presets) {
      for (const page of pages) {
        expect(page.path).not.toContain(meme.id)
        for (const related of page.related ?? []) expect(related).not.toContain(meme.id)
      }
      expect(isPrerenderedPath(`/${meme.id}`, ['en'])).toBe(false)
      expect(ogImagePath({ path: `/${meme.id}`, locale: 'en' })).toBe(SITE_OG_IMAGE)
    }
  })

  it('入口指向宿主落地页的区块锚点', () => {
    expect(memePage(fixture)).toEqual({ slug: host.slug, hash: fixture.id })
    expect(() => memePage({ ...fixture, host: 'missing' })).toThrow()
  })

  it('宿主落地页有它的区块（示例、说明和生成入口），其他落地页的 More memes 不列它', () => {
    expect(hostedMemes(host, [...landingMemes, fixture])).toEqual([fixture])
    expect(hostedMemes(other, [...landingMemes, fixture])).toEqual([])
    const html = render(<MemeLanding meme={host} hosted={[fixture]} />)
    expect(html).toContain(`id="${fixture.id}"`)
    expect(html).toContain(fixture.intro)
    expect(html).toContain(`poster="${fixture.example.poster}"`)
    // 指向不收录的生成页，须标成操作入口，否则构建期链接图检查（check:links）判为正文链到不可索引页
    const cta = html.match(new RegExp(`<a[^>]*href="/create\\?meme=${fixture.id}"[^>]*>`))?.[0]
    expect(cta).toContain('data-link-zone="action"')
    for (const meme of presets)
      expect(render(<MemeLanding meme={other} hosted={[]} />)).not.toContain(meme.card.image)
  })

  it('生成页梗选项列出全部梗，包括预置动作', () => {
    const catalog = [...landingMemes, fixture]
    const noop = () => {}
    const html = render(
      <CreateForm
        memes={catalog}
        meme={fixture}
        onSelectMeme={noop}
        upload={{ kind: 'empty' }}
        onFile={noop}
        signInHref={null}
        rights={false}
        onRights={noop}
        action={{ kind: 'generate', disabled: true }}
        submitting={false}
        onGenerate={noop}
        error={null}
      />,
    )
    for (const item of catalog) expect(html).toContain(`value="${item.id}"`)
    expect(html).toMatch(new RegExp(`checked="" value="${fixture.id}"`))
  })
})

describe('投诉表单校验与接口规则一致', () => {
  const valid = {
    category: 'likeness' as const,
    targetUrl: '',
    description: 'A video uses my face.',
    contactEmail: 'me@example.com',
    declaration: true,
  }

  it('完整填写时没有错误，空字段不发送', () => {
    expect(validateReport(valid)).toEqual({})
    expect(reportBody(valid)).toEqual({
      category: 'likeness',
      description: 'A video uses my face.',
      contactEmail: 'me@example.com',
      declaration: true,
    })
  })

  it('逐项指出缺少或不对的字段', () => {
    expect(
      validateReport({
        category: '',
        targetUrl: '',
        description: ' ',
        contactEmail: 'x',
        declaration: false,
      }),
    ).toEqual({ category: true, target: true, contactEmail: true, declaration: true })
    expect(validateReport({ ...valid, targetUrl: 'javascript:alert(1)' })).toEqual({
      targetUrl: true,
    })
    expect(validateReport({ ...valid, description: '', targetUrl: 'https://x.example/v' })).toEqual(
      {},
    )
  })
})

describe('生成页上传', () => {
  const picture = new File(['x'], 'cat.png', { type: 'image/png' })
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fileId = '01a24168-dadc-74a3-baf6-bba204939fd1'

  it('审核无法判断时显示选图建议和申诉入口', () => {
    const meme = memes[0]
    if (!meme) throw new Error('missing meme')
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
    const noop = () => {}
    const html = renderToString(
      <RouterContextProvider router={router}>
        <CreateForm
          memes={memes}
          meme={meme}
          onSelectMeme={noop}
          upload={{ kind: 'blocked', reason: 'unsure' }}
          onFile={noop}
          signInHref={null}
          rights={false}
          onRights={noop}
          action={{ kind: 'generate', disabled: true }}
          submitting={false}
          onGenerate={noop}
          error={null}
        />
      </RouterContextProvider>,
    )
    expect(html.replaceAll('&#x27;', "'")).toContain(
      "We couldn't tell if this picture is okay. Clear, well-lit pictures where faces are easy to see work best.",
    )
    expect(html).toMatch(/href="\/report"[^>]*>appeal this decision<\/a>/)
  })

  it('服务器记录所选照片的确认后才传输图片，审核通过后返回文件 id', async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) =>
      String(url) === '/api/files/uploads'
        ? json({ fileId, uploadUrl: 'https://r2.example/put', headers: {} })
        : String(url).startsWith('https://')
          ? new Response(null, { status: 200 })
          : json({ id: fileId, status: 'ready' }),
    ) as unknown as typeof fetch
    await expect(uploadMemePicture('w', picture, true, fetcher)).resolves.toBe(fileId)
    const [url, init] = vi.mocked(fetcher).mock.calls[0] ?? []
    expect(url).toBe('/api/files/uploads')
    expect(JSON.parse(String(init?.body))).toEqual({
      workspaceId: 'w',
      mime: picture.type,
      size: picture.size,
      filename: picture.name,
      rightsConfirmed: true,
      version: MEME_TERMS_VERSION,
    })
  })

  it('未勾选时不发声明，服务器拒绝声明时不传输图片或请求审核', async () => {
    const fetcher = vi.fn(async () => json({ error: { code: 'TERMS_NOT_ACCEPTED' } }, 409))
    await expect(uploadMemePicture('w', picture, false, fetcher)).rejects.toMatchObject({
      code: 'RIGHTS_NOT_CONFIRMED',
    })
    expect(fetcher).not.toHaveBeenCalled()
    await expect(uploadMemePicture('w', picture, true, fetcher)).rejects.toMatchObject({
      code: 'TERMS_NOT_ACCEPTED',
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('审核拦截带回原因；非图片不上传', async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) =>
      String(url) === '/api/files/uploads'
        ? json({ fileId, uploadUrl: 'https://r2.example/put', headers: {} })
        : String(url).startsWith('https://')
          ? new Response(null, { status: 200 })
          : json({ error: { code: 'UPLOAD_BLOCKED', details: { reason: 'public_figure' } } }, 422),
    ) as unknown as typeof fetch
    await expect(uploadMemePicture('w', picture, true, fetcher)).rejects.toMatchObject({
      code: 'UPLOAD_BLOCKED',
      reason: 'public_figure',
    })
    const video = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
    await expect(uploadMemePicture('w', video, true, fetcher)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
    })
  })
})

describe('真实生成暂未开放', () => {
  const meme = landingMemes[0]
  if (!meme) throw new Error('missing meme')
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  const render = (node: React.ReactNode) =>
    renderToString(<RouterContextProvider router={router}>{node}</RouterContextProvider>)
  const noop = () => {}
  const form = (patch: Partial<CreateFormProps>) =>
    render(
      <CreateForm
        memes={memes}
        meme={meme}
        onSelectMeme={noop}
        upload={{ kind: 'empty' }}
        onFile={noop}
        signInHref={null}
        rights={false}
        onRights={noop}
        action={{ kind: 'generate', disabled: false }}
        submitting={false}
        onGenerate={noop}
        error={null}
        {...patch}
      />,
    )
  const closeGeneration = () => {
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
  }
  const button = (html: string, label: RegExp) =>
    html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${label.source}`, 's'))?.[0] ?? ''
  const text = (html: string) => html.replaceAll('&#x27;', "'").replaceAll('<!-- -->', '')

  it('开放时（未经构建即如此）没有说明，首页、梗页与生成页照旧', () => {
    expect(generationClosedNotice()).toBeNull()
    for (const html of [render(<HomeHero />), render(<MemeLanding meme={meme} />), form({})])
      expect(html).not.toContain('data-testid="generation-closed"')
    const html = form({})
    expect(button(html, /Upload a picture/)).not.toMatch(/\sdisabled=""/)
    expect(button(html, /Generate/)).not.toMatch(/\sdisabled=""/)
  })

  it('关闭时生成页顶部写明暂未开放，上传、使用权确认与生成按钮都不可用', () => {
    const closed = generationClosedNotice(false)
    expect(closed).toEqual({
      title: "Video generation isn't live yet.",
      next: expect.stringContaining('15 free credits'),
    })
    const html = form({ closed })
    expect(text(html)).toContain("Video generation isn't live yet.")
    expect(html).toContain('data-testid="generation-closed"')
    expect(button(html, /Upload a picture/)).toMatch(/\sdisabled=""/)
    expect(button(html, /Generate/)).toMatch(/\sdisabled=""/)
    // 已有图片（例如回到旧任务）时，换图与使用权确认同样不可用；开放时可用
    const upload = {
      kind: 'ready',
      name: 'cat.png',
      fileId: '01a24168-dadc-74a3-baf6-bba204939fd1',
      previewUrl: '/icon-512.png',
    } as const
    const checkbox = /<button[^>]*role="checkbox"[^>]*\sdisabled=""/
    const ready = form({ closed, upload })
    expect(button(ready, /Replace/)).toMatch(/\sdisabled=""/)
    expect(ready).toMatch(checkbox)
    const readyOpen = form({ upload })
    expect(button(readyOpen, /Replace/)).not.toMatch(/\sdisabled=""/)
    expect(readyOpen).not.toMatch(checkbox)
    // 未登录访客：上传区不再引向登录，主按钮也不是登录入口
    const signedOut = form({ closed, signInHref: '/create', action: { kind: 'sign-in' } })
    expect(signedOut).not.toContain('href="/login')
    expect(button(signedOut, /Generate/)).toMatch(/\sdisabled=""/)
  })

  it('关闭时首页和梗落地页的生成入口照常链到生成页，旁边写同一句说明', () => {
    closeGeneration()
    const notice = generationClosedNotice()
    if (!notice?.next) throw new Error('missing notice')
    const line = `${notice.title} ${notice.next}`
    const home = text(render(<HomeHero />))
    expect(home).toContain(line)
    expect(home).toMatch(/href="\/create"/)
    // 同一位置原本的注册赠送说明由这句代替（已含赠送）
    expect(home).not.toContain(
      'Eligible new accounts get 15 free credits after email verification.<',
    )
    const landing = text(render(<MemeLanding meme={meme} />))
    expect(landing).toContain(line)
    expect(landing).toContain(`href="/create?meme=${meme.id}"`)
  })
})
