import { readFileSync } from 'node:fs'
import { expect, type Page, type Request, test } from '@playwright/test'
import { hydrated, message } from './fixtures.ts'

// 免费滑块动画页（openspec add-obsession-animation tasks 5.4）：打开页面、输入、拖动滑块、保存 GIF 与视频。
// 导航前就开始记录请求：输入、拖动与导出期间只许同源静态文件的 GET，任何请求（含页面加载时站点自身的请求）
// 都不许带上访客输入；下载的文件按字节核对格式，结果区写明实际尺寸。
const PATH = '/obsession-animation'
// 不会出现在页面其他地方的测试输入（不超过 12 个字形簇）
const PROBE = 'ZQ Probe 42'

/** 本地 e2e 打在 Vite dev 服务器上（playwright.config.ts：未设 STAGING_URL / PRODUCTION_URL 时） */
const VITE_DEV = !process.env.STAGING_URL && !process.env.PRODUCTION_URL

/**
 * 同源静态文件：构建产物、页面素材与字体；blob/data 地址是本地成片。
 * Vite dev 下，点保存时按需加载的导出模块、GIF Worker 与 gifenc 以源码路径提供：只放行浏览器按脚本加载的请求
 * （import() 与 module Worker 的资源类型都是 script），同路径的 fetch / XHR 仍算对外请求
 */
function isStatic(request: Request, origin: string) {
  const url = new URL(request.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return true
  if (url.origin !== origin || request.method() !== 'GET') return false
  // 源码前缀下一律按这一条判定，不再落到下面的后缀规则：带 .svg、.png 等后缀的同前缀 fetch / XHR 也照样记录
  if (/^\/(src|node_modules\/\.vite|@fs|@id|@vite)\//.test(url.pathname))
    return VITE_DEV && request.resourceType() === 'script'
  return (
    /^\/(assets|obsession|fonts)\//.test(url.pathname) ||
    /\.(woff2?|svg|png|webp)$/.test(url.pathname)
  )
}

/** 记录页面发出的请求：operating 期间的非静态请求，以及任何带上测试输入的请求 */
function recordRequests(page: Page, origin: string) {
  const record = { operating: false, outside: [] as string[], leaked: [] as string[] }
  page.on('request', (request) => {
    const body = request.postData() ?? ''
    if (decodeURIComponent(request.url()).includes(PROBE) || body.includes(PROBE))
      record.leaked.push(request.url())
    if (record.operating && !isStatic(request, origin))
      record.outside.push(`${request.method()} ${request.url()}`)
  })
  return record
}

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')

/** 文件头：GIF89a、MP4 的 ftyp 盒、WebM 的 EBML 头 */
function formatOf(bytes: Buffer): string {
  if (bytes.subarray(0, 6).toString('latin1') === 'GIF89a') return 'GIF'
  if (bytes.subarray(4, 8).toString('latin1') === 'ftyp') return 'MP4'
  if (bytes.readUInt32BE(0) === 0x1a45dfa3) return 'WebM'
  return 'unknown'
}

const FORMATS = { gif: 'GIF', mp4: 'MP4', webm: 'WebM' } as const

/** 点保存、等成片，核对结果区尺寸与下载文件，返回实际格式与文件字节 */
async function exportOnce(page: Page, button: string, pattern: string) {
  await page.getByRole('button', { name: message(button) }).click()
  const done = new RegExp(fill(message('obsession_export_done'), { format: `(${pattern})` }), 'i')
  await expect(page.getByText(done)).toBeVisible({ timeout: 60_000 })
  // 标题用了大写样式：取原始文字（textContent）而不是 innerText，再归一到文件格式名
  const text = (await page.getByText(done).textContent()) ?? ''
  const key = text.match(new RegExp(pattern, 'i'))?.[0].toLowerCase() as keyof typeof FORMATS
  const format = FORMATS[key]
  expect(format, text).toBeTruthy()
  // 结果区写明实际尺寸
  await expect(
    page.getByText(
      fill(message('obsession_export_format'), { format, width: '720', height: '1280' }),
    ),
  ).toBeVisible()
  const download = page.getByRole('link', { name: message('obsession_export_download') })
  await expect(download).toHaveAttribute('href', /^blob:/)
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
  expect(file.suggestedFilename()).toBe(`obsession-animation.${format.toLowerCase()}`)
  const bytes = readFileSync(await file.path())
  expect(bytes.length).toBeGreaterThan(10_000)
  expect(formatOf(bytes)).toBe(format)
  await page.getByRole('button', { name: message('obsession_export_edit_again') }).click()
  return { format, bytes }
}

/** 在浏览器里读回下载的视频：可播放时长（录屏 WebM 头里没有时长，跳到末尾后读） */
function durationOf(page: Page, bytes: Buffer, type = '') {
  return page.evaluate(
    async ({ base64, type }) => {
      const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const video = document.createElement('video')
      video.muted = true
      video.src = URL.createObjectURL(new Blob([data], { type }))
      await new Promise((resolve) => {
        video.onloadedmetadata = resolve
      })
      if (!Number.isFinite(video.duration)) {
        await new Promise((resolve) => {
          video.ondurationchange = () => Number.isFinite(video.duration) && resolve(null)
          video.currentTime = Number.MAX_SAFE_INTEGER
        })
      }
      URL.revokeObjectURL(video.src)
      return video.duration
    },
    { base64: bytes.toString('base64'), type },
  )
}

/** 成片时长与 8 秒相差不超过 0.75 秒（与导出时的校验同一口径） */
function expectFullLength(seconds: number) {
  expect(Math.abs(seconds - 8), `成片 ${seconds} 秒`).toBeLessThanOrEqual(0.75)
}

const VIDEO_MIME: Record<string, string> = { MP4: 'video/mp4', WebM: 'video/webm' }

test('滑块动画页：输入、拖动滑块、保存 GIF 与视频，全程不外发输入', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const record = recordRequests(page, new URL(baseURL ?? 'http://localhost').origin)

  expect((await page.goto(PATH))?.status()).toBe(200)
  await hydrated(page)
  // 站点自身的加载请求（页头账户、公告）在操作开始前完成
  await page.waitForLoadState('networkidle')
  record.operating = true
  await expect(page.getByRole('heading', { level: 1, name: message('obsession_h1') })).toBeVisible()

  await page.getByRole('textbox', { name: message('obsession_bubble_text') }).fill(PROBE)
  const slider = page.getByRole('slider', { name: message('obsession_slider_label') })
  await slider.fill('43')
  await expect(slider).toHaveValue('43')
  await page.getByRole('button', { name: message('obsession_play') }).click()

  await exportOnce(page, 'obsession_export_gif', 'GIF')
  const video = await exportOnce(page, 'obsession_export_video', 'MP4|WebM')
  expectFullLength(await durationOf(page, video.bytes, VIDEO_MIME[video.format]))
  expect(record.outside, '输入、拖动与导出只能在浏览器本地完成，不能请求接口或第三方').toEqual([])
  expect(record.leaked, '访客输入不能出现在任何请求里').toEqual([])
})

// 反例：与 dev 源码模块同前缀的同源 fetch / XHR（带不带静态后缀）不算静态文件，照样记为对外请求
test('滑块动画页：同源 fetch 与 XHR 即使路径像源码模块也被记录', async ({ page, baseURL }) => {
  const record = recordRequests(page, new URL(baseURL ?? 'http://localhost').origin)
  await page.goto(PATH)
  await hydrated(page)
  await page.waitForLoadState('networkidle')
  record.operating = true
  await page.evaluate(async () => {
    for (const path of ['/src/example-interface', '/src/example-interface.svg'])
      await fetch(path).catch(() => undefined)
    for (const path of ['/@vite/example-interface', '/@vite/example-interface.png'])
      await new Promise((resolve) => {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', path)
        xhr.onloadend = resolve
        xhr.send()
      })
  })
  expect(record.outside).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^GET .*\/src\/example-interface$/),
      expect.stringMatching(/^GET .*\/src\/example-interface\.svg$/),
      expect.stringMatching(/^GET .*\/@vite\/example-interface$/),
      expect.stringMatching(/^GET .*\/@vite\/example-interface\.png$/),
    ]),
  )
})

// 浏览器只能录 WebM（如旧版 Firefox）：保存视频得到 WebM，结果区与文件名、文件头一致，成片 8 秒
test('滑块动画页：只能录 WebM 的浏览器保存视频', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    const supported = MediaRecorder.isTypeSupported.bind(MediaRecorder)
    MediaRecorder.isTypeSupported = (type) => !type.startsWith('video/mp4') && supported(type)
  })
  await page.goto(PATH)
  await hydrated(page)
  const { format, bytes } = await exportOnce(page, 'obsession_export_video', 'MP4|WebM')
  expect(format).toBe('WebM')
  expectFullLength(await durationOf(page, bytes, VIDEO_MIME.WebM))
})

// 首选的 MP4/H.264 录不了、备选的通用 MP4 录出掉帧短片（用暂停模拟）时：
// 不收短片，继续换下一种格式，最终成片仍是完整的 8 秒
test('滑块动画页：首选视频格式不可用、备选格式录出短片时，换格式得到完整成片', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const Native = MediaRecorder
    class Fallback extends Native {
      constructor(stream: MediaStream, options?: MediaRecorderOptions) {
        if (options?.mimeType?.includes('avc1'))
          throw new DOMException('not supported', 'NotSupportedError')
        super(stream, options)
        if (options?.mimeType === 'video/mp4') {
          const start = this.start.bind(this)
          // 暂停的 2.5 秒不计入成片：录完 8 秒，文件只有约 5.5 秒
          this.start = (timeslice?: number) => {
            start(timeslice)
            setTimeout(() => this.state === 'recording' && this.pause(), 2000)
            setTimeout(() => this.state === 'paused' && this.resume(), 4500)
          }
        }
      }
    }
    window.MediaRecorder = Fallback
  })
  await page.goto(PATH)
  await hydrated(page)
  const { format, bytes } = await exportOnce(page, 'obsession_export_video', 'MP4|WebM')
  expect(format).toBe('WebM')
  expectFullLength(await durationOf(page, bytes, VIDEO_MIME.WebM))
})

// 录完 8 秒、正在读回校验成片时点取消：按取消结束，不再显示下载，校验用的对象地址被释放
test('滑块动画页：视频读回校验阶段点取消，不显示结果', async ({ page }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => {
    const record = window as unknown as { created: string[]; revoked: string[] }
    record.created = []
    record.revoked = []
    const create = URL.createObjectURL.bind(URL)
    const revoke = URL.revokeObjectURL.bind(URL)
    URL.createObjectURL = (object) => {
      const url = create(object)
      record.created.push(url)
      return url
    }
    URL.revokeObjectURL = (url) => {
      record.revoked.push(url)
      revoke(url)
    }
    // 读回校验用的是不挂进页面的 video：让它晚 4 秒才开始加载，留出点取消的时间
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
    if (!src?.get || !src.set) return
    const { get, set } = src
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      get() {
        return get.call(this)
      },
      set(value: string) {
        if (value.startsWith('blob:') && !this.isConnected)
          setTimeout(() => set.call(this, value), 4000)
        else set.call(this, value)
      },
    })
  })
  await page.goto(PATH)
  await hydrated(page)
  await page.getByRole('button', { name: message('obsession_export_video') }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100', {
    timeout: 20_000,
  })
  await page.waitForTimeout(1_000)
  await page.getByRole('button', { name: message('obsession_export_cancel') }).click()
  await expect(page.getByText(message('obsession_export_cancelled'))).toBeVisible()
  // 等过原本的读回时间，结果也不会再出现
  await page.waitForTimeout(5_000)
  await expect(page.getByText(message('obsession_export_cancelled'))).toBeVisible()
  await expect(page.getByRole('link', { name: message('obsession_export_download') })).toHaveCount(
    0,
  )
  const { created, revoked } = await page.evaluate(() => {
    const record = window as unknown as { created: string[]; revoked: string[] }
    return { created: [...record.created], revoked: [...record.revoked] }
  })
  expect(created.length).toBeGreaterThan(0)
  expect(created.filter((url) => !revoked.includes(url))).toEqual([])
})
