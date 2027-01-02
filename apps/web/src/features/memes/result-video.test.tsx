// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { memes } from './config.ts'
import { StageView } from './ui/stage-view.tsx'
import { useResultShare } from './ui/use-result-share.ts'

const prepare = vi.hoisted(() => vi.fn<() => Promise<File | null>>())
vi.mock('./share.ts', async (original) => ({
  ...(await original<typeof import('./share.ts')>()),
  prepareShareFile: prepare,
}))

const url = '/api/files/f?workspaceId=w'
const meme = memes[0] as (typeof memes)[number]

function ResultPage() {
  const share = useResultShare(url, meme)
  return (
    <StageView
      stage={{ kind: 'result', downloadUrl: url }}
      meme={meme}
      picture={null}
      queueRule={null}
      actions={{ ...share, onMakeAnother: vi.fn(), onTryAgain: vi.fn() }}
    />
  )
}

function show() {
  const { container } = render(<ResultPage />)
  return () => container.querySelector('video')?.getAttribute('src')
}

function supportShare() {
  Object.assign(navigator, { share: vi.fn(), canShare: () => true })
}

afterEach(() => {
  cleanup()
  prepare.mockReset()
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'canShare')
  vi.restoreAllMocks()
})

it('不能系统分享时不整段预取，地址带起始片段显示首帧；下载地址不带', () => {
  const src = show()
  expect(src()).toBe(`${url}#t=0.001`)
  expect(prepare).not.toHaveBeenCalled()
  expect(screen.getByRole('link', { name: m.memes_download() }).getAttribute('href')).toBe(
    `${url}&download=1`,
  )
})

it('能系统分享时用已下载的附件显示首帧，不再下载第二遍；附件不可用时退回起始片段', async () => {
  supportShare()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:clip')
  prepare.mockResolvedValueOnce(new File([], 'a.mp4'))
  const src = show()
  expect(src()).toBe(url)
  await waitFor(() => expect(src()).toBe('blob:clip#t=0.001'))

  cleanup()
  prepare.mockRejectedValueOnce(new Error('offline'))
  const fallback = show()
  await waitFor(() => expect(fallback()).toBe(`${url}#t=0.001`))
})

it('附件下载完之前已点播放，不换地址打断播放', async () => {
  supportShare()
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:clip')
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  let finish: (file: File) => void = () => {}
  prepare.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const src = show()
  fireEvent.click(screen.getByRole('button', { name: m.memes_play() }))
  finish(new File([], 'a.mp4'))
  await waitFor(() => expect(create).toHaveBeenCalled())
  await waitFor(() => screen.getByText(m.memes_share()))
  expect(src()).toBe(url)
})
