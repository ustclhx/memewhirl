import { readFileSync } from 'node:fs'
import { expect, type Request, test } from '@playwright/test'
import { hydrated, message } from './fixtures.ts'

// 免费滑块动画页（openspec add-obsession-animation tasks 5.4）：打开页面、输入、拖动滑块、保存 GIF 与视频。
// 导航前就开始记录请求：输入、拖动与导出期间只许同源静态文件的 GET，任何请求（含页面加载时站点自身的请求）
// 都不许带上访客输入；下载的文件按字节核对格式，结果区写明实际尺寸。
const PATH = '/obsession-animation'
// 不会出现在页面其他地方的测试输入（不超过 12 个字形簇）
const PROBE = 'ZQ Probe 42'

/** 同源静态文件：构建产物、页面素材与字体；blob/data 地址是本地成片 */
function isStatic(request: Request, origin: string) {
  const url = new URL(request.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return true
  if (url.origin !== origin || request.method() !== 'GET') return false
  return (
    /^\/(assets|obsession|fonts)\//.test(url.pathname) ||
    /\.(woff2?|svg|png|webp)$/.test(url.pathname)
  )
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

test('滑块动画页：输入、拖动滑块、保存 GIF 与视频，全程不外发输入', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const origin = new URL(baseURL ?? 'http://localhost').origin
  let operating = false
  const outside: string[] = []
  const leaked: string[] = []
  page.on('request', (request) => {
    const body = request.postData() ?? ''
    if (decodeURIComponent(request.url()).includes(PROBE) || body.includes(PROBE))
      leaked.push(request.url())
    if (operating && !isStatic(request, origin))
      outside.push(`${request.method()} ${request.url()}`)
  })

  expect((await page.goto(PATH))?.status()).toBe(200)
  await hydrated(page)
  // 站点自身的加载请求（页头账户、公告）在操作开始前完成
  await page.waitForLoadState('networkidle')
  operating = true
  await expect(page.getByRole('heading', { level: 1, name: message('obsession_h1') })).toBeVisible()

  await page.getByRole('textbox', { name: message('obsession_bubble_text') }).fill(PROBE)
  const slider = page.getByRole('slider', { name: message('obsession_slider_label') })
  await slider.fill('43')
  await expect(slider).toHaveValue('43')
  await page.getByRole('button', { name: message('obsession_play') }).click()

  for (const [button, pattern] of [
    ['obsession_export_gif', 'GIF'],
    ['obsession_export_video', 'MP4|WebM'],
  ] as const) {
    await page.getByRole('button', { name: message(button) }).click()
    const done = new RegExp(fill(message('obsession_export_done'), { format: `(${pattern})` }))
    await expect(page.getByText(done)).toBeVisible({ timeout: 60_000 })
    const format = (await page.getByText(done).innerText()).match(new RegExp(pattern))?.[0] ?? ''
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
    const path = await file.path()
    const bytes = readFileSync(path)
    expect(bytes.length).toBeGreaterThan(10_000)
    expect(formatOf(bytes)).toBe(format)
    await page.getByRole('button', { name: message('obsession_export_edit_again') }).click()
  }
  expect(outside, '输入、拖动与导出只能在浏览器本地完成，不能请求接口或第三方').toEqual([])
  expect(leaked, '访客输入不能出现在任何请求里').toEqual([])
})
