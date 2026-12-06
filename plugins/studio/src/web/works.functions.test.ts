import { expect, it, vi } from 'vitest'
import { publishStudioWork } from './publish.ts'
import { getStudioWorks, publishStudioWorkFn, unpublishStudioWorkFn } from './works.functions.ts'

const studio = vi.hoisted(() => ({ galleryEnabled: false }))
vi.mock('@web/server/template-config.ts', () => ({
  templateConfig: { plugins: { studio }, ai: { image: true, video: true } },
}))
vi.mock('@web/server/middleware.ts', () => ({ withWorkspace: {} }))
vi.mock('@web/server/runtime.ts', () => ({
  getWebRuntime: () => ({}),
  pluginUnavailable: () => false,
}))
vi.mock('@tanstack/react-start/server', () => ({ setResponseStatus: vi.fn() }))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = {
      middleware: () => fn,
      inputValidator: () => fn,
      handler: (handler: unknown) => handler,
    }
    return fn
  },
}))
vi.mock('./works.ts', () => ({
  listStudioWorks: async () => ({ works: [], nextCursor: null }),
}))
const unpublish = vi.hoisted(() => vi.fn(async () => ({ id: 'work', visibility: 'private' })))
vi.mock('./publish.ts', () => ({
  publishStudioWork: vi.fn(),
  unpublishStudioWork: unpublish,
  getStudioPublishQuota: async () => ({ limit: 20, remaining: 0 }),
}))

it('作品列表返回配置中的开关；关闭后发布被拒，所有者仍可通过原有撤回入口提交', async () => {
  const context = {
    workspace: { id: 'workspace', slug: 'mine' },
    member: { role: 'owner' },
    user: { id: 'owner' },
    workspaceReadOnly: false,
    db: {},
  }
  const fileId = '01989d05-08a5-770b-8d81-e5d075f612ad'
  // 直接调用处理器，跳过 RPC 传输；请求身份沿用空间中间件提供的上下文。
  const call = (action: unknown, data: object) =>
    (action as (args: { context: typeof context; data: object }) => Promise<unknown>)({
      context,
      data,
    })
  await expect(call(getStudioWorks, { slug: 'mine' })).resolves.toMatchObject({
    galleryEnabled: false,
    quota: null,
  })
  await expect(
    call(publishStudioWorkFn, { slug: 'mine', fileId, title: 'My work', showPrompt: false }),
  ).resolves.toMatchObject({
    ok: false,
    error: { code: 'NOT_FOUND' },
  })
  expect(publishStudioWork).not.toHaveBeenCalled()
  await expect(call(unpublishStudioWorkFn, { slug: 'mine', fileId })).resolves.toMatchObject({
    ok: true,
    work: { visibility: 'private' },
  })
  expect(unpublish).toHaveBeenCalledExactlyOnceWith(context.db, {
    workspaceId: 'workspace',
    fileId,
    actor: { userId: 'owner', role: 'owner', workspaceReadOnly: false },
  })
  studio.galleryEnabled = true
  await expect(call(getStudioWorks, { slug: 'mine' })).resolves.toMatchObject({
    galleryEnabled: true,
    quota: { remaining: 0 },
  })
})
