// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { baseLocale, overwriteGetLocale } from '../../paraglide/runtime.js'

const fileId = '019bb460-a610-7000-8000-000000000002'
const calls = vi.hoisted(() => ({
  acceptTerms: vi.fn(async (_: { data: object }) => ({ acceptedAt: '' })),
  submitMeme: vi.fn(async (_: { data: object }) => ({ taskId: 'task', lane: 'paid' })),
  upload: vi.fn(async () => '019bb460-a610-7000-8000-000000000002'),
}))
vi.mock('./generate.functions.ts', () => ({
  MEME_TERMS_VERSION: 'terms',
  acceptTerms: calls.acceptTerms,
  submitMeme: calls.submitMeme,
  getMemeTask: vi.fn(),
}))
vi.mock('./account.functions.ts', () => ({
  getMemeAccount: async () => ({ workspaceId: 'w', workspaceSlug: 'w', balance: 100 }),
}))
vi.mock('./queue-rule.functions.ts', () => ({ getPublicFreeLaneRule: vi.fn() }))
vi.mock('./upload.ts', async (original) => ({
  ...(await original<typeof import('./upload.ts')>()),
  uploadMemePicture: calls.upload,
}))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(async () => {}),
}))
const { CreatePage } = await import('./ui/create-page.tsx')
overwriteGetLocale(() => baseLocale)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const general = { fileId, version: 'terms', rightsConfirmed: true }
const box = () => screen.getByRole('checkbox')
const checked = () => box().getAttribute('aria-checked') === 'true'

/** 选图并勾选；勾选后才上传 */
async function uploadFor(memeId: string) {
  const view = render(<CreatePage memeId={memeId} taskId={undefined} />)
  await screen.findByRole('button', { name: /20|8/ })
  const input = view.container.querySelector('input[type="file"]')
  if (!input) throw new Error('缺少文件输入框')
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'me.png', { type: 'image/png' })] },
  })
  await waitFor(() => expect(box().hasAttribute('disabled')).toBe(false))
  fireEvent.click(box())
  await waitFor(() => expect(checked()).toBe(true))
  await waitFor(() => expect(box().hasAttribute('disabled')).toBe(false))
  return view
}
const generate = (container: HTMLElement) =>
  fireEvent.submit(container.querySelector('form') as HTMLFormElement)

it('从其他梗换到时装秀，已上传的图片要重新确认是本人；提交带本人确认', async () => {
  const { container, rerender } = await uploadFor('dance')
  expect(calls.acceptTerms).not.toHaveBeenCalled()

  // 同一条规则的梗之间切换，确认仍有效
  rerender(<CreatePage memeId="sway" taskId={undefined} />)
  expect(checked()).toBe(true)

  rerender(<CreatePage memeId="fashion-show" taskId={undefined} />)
  expect(screen.getByText(m.memes_rights_self())).toBeDefined()
  expect(checked()).toBe(false)
  generate(container)
  expect(calls.submitMeme).not.toHaveBeenCalled()

  fireEvent.click(box())
  await waitFor(() => expect(checked()).toBe(true))
  expect(calls.acceptTerms).toHaveBeenCalledWith({ data: { ...general, selfConfirmed: true } })
  await waitFor(() => expect(box().hasAttribute('disabled')).toBe(false))
  generate(container)
  await waitFor(() =>
    expect(calls.submitMeme).toHaveBeenCalledWith({
      data: { memeId: 'fashion-show', fileId, rightsConfirmed: true, selfConfirmed: true },
    }),
  )
})

it('在时装秀直接上传时同时记下本人确认；没记上就不算勾选，图片保留', async () => {
  await uploadFor('fashion-show')
  expect(calls.acceptTerms).toHaveBeenCalledWith({ data: { ...general, selfConfirmed: true } })
  cleanup()

  calls.acceptTerms.mockRejectedValueOnce(new Error('offline'))
  const view = render(<CreatePage memeId="fashion-show" taskId={undefined} />)
  await screen.findByRole('button', { name: /20/ })
  fireEvent.change(view.container.querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files: [new File(['x'], 'me.png', { type: 'image/png' })] },
  })
  await waitFor(() => expect(box().hasAttribute('disabled')).toBe(false))
  fireEvent.click(box())
  expect(await screen.findByTestId('generate-error')).toBeDefined()
  expect(checked()).toBe(false)
  expect(screen.getByText('me.png')).toBeDefined()
})

it('其他梗提交时不带本人确认', async () => {
  const { container } = await uploadFor('dance')
  generate(container)
  await waitFor(() =>
    expect(calls.submitMeme).toHaveBeenCalledWith({
      data: { memeId: 'dance', fileId, rightsConfirmed: true },
    }),
  )
  expect(calls.acceptTerms).not.toHaveBeenCalled()
})
