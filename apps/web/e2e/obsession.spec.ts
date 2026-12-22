import { expect, type Request, test } from '@playwright/test'
import { hydrated, message } from './fixtures.ts'

// 免费滑块动画页（openspec add-obsession-animation tasks 5.5）：打开页面、拖动滑块、保存视频与 GIF；
// 画面与编码都在浏览器本地完成，保存过程中除本站静态文件外不发任何请求。
const PATH = '/obsession-animation'

/** 本站静态文件：构建产物、页面素材与字体；其余请求（接口、服务端函数、第三方）都算违规 */
function isStatic(request: Request, origin: string) {
  const url = new URL(request.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return true
  if (url.origin !== origin) return false
  return /^\/(assets|obsession|fonts)\/|\.(js|css|woff2?|svg|png|webp)$/.test(url.pathname)
}

test('滑块动画页：拖动滑块，保存视频与 GIF，导出时只读静态文件', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const origin = new URL(baseURL ?? 'http://localhost').origin
  expect((await page.goto(PATH))?.status()).toBe(200)
  await hydrated(page)
  await expect(page.getByRole('heading', { level: 1, name: message('obsession_h1') })).toBeVisible()

  const slider = page.getByRole('slider', { name: message('obsession_slider_label') })
  await slider.fill('43')
  await expect(slider).toHaveValue('43')
  await page.getByRole('button', { name: message('obsession_play') }).click()

  const outside: string[] = []
  page.on('request', (request) => {
    if (!isStatic(request, origin)) outside.push(request.url())
  })

  // 先保存 GIF（各浏览器都支持），再保存视频（无头 Chromium 支持 MediaRecorder）
  for (const [button, format] of [
    ['obsession_export_gif', 'GIF'],
    ['obsession_export_video', /MP4|WebM/],
  ] as const) {
    await page.getByRole('button', { name: message(button) }).click()
    const done =
      typeof format === 'string'
        ? message('obsession_export_done').replace('{format}', format)
        : new RegExp(message('obsession_export_done').replace('{format}', `(${format.source})`))
    await expect(page.getByText(done)).toBeVisible({ timeout: 60_000 })
    const download = page.getByRole('link', { name: message('obsession_export_download') })
    await expect(download).toHaveAttribute('href', /^blob:/)
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
    expect(file.suggestedFilename()).toMatch(/^obsession-animation\.(gif|mp4|webm)$/)
    await page.getByRole('button', { name: message('obsession_export_edit_again') }).click()
  }
  expect(outside, '导出只能在浏览器本地完成，不能请求接口或第三方').toEqual([])
})
