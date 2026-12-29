import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { insufficientCreditsError } from '@memewhirl/shared'
import { afterEach, expect, it, vi } from 'vitest'

// 业务错误经全局函数中间件与框架的序列化往返后，浏览器收到的错误码、说明与详情不变
// 单元测试不经过构建插件，handler 只收到一个参数：这里补上构建后的形状，让函数本体也执行
vi.mock('@tanstack/react-start', async (importOriginal) => {
  const original = await importOriginal<typeof import('@tanstack/react-start')>()
  type Builder = Record<
    'middleware' | 'inputValidator' | 'handler',
    (...args: unknown[]) => unknown
  >
  const wrap = (builder: Builder): object => ({
    middleware: (list: unknown) => wrap(builder.middleware(list) as Builder),
    inputValidator: (check: unknown) => wrap(builder.inputValidator(check) as Builder),
    handler: (run: unknown) => builder.handler(() => {}, run),
  })
  return {
    ...original,
    createServerFn: (options: Parameters<typeof original.createServerFn>[0]) =>
      wrap(original.createServerFn(options) as unknown as Builder),
  }
})
const submit = vi.hoisted(() => vi.fn())
vi.mock('./generate.server.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./generate.server.ts')>()),
  submitMemeGeneration: submit,
}))
vi.mock('../../plugins.gen.ts', () => ({
  default: [{ id: 'media', entry: { submitMemeMedia: () => {} } }],
}))
vi.mock('../../server/runtime.ts', () => ({
  getWebRuntime: () => ({}),
  pluginUnavailable: () => false,
}))
vi.mock('../../server/middleware.ts', async () => {
  const { createMiddleware } = await import('@tanstack/react-start')
  return {
    withRealSession: createMiddleware({ type: 'function' }).server(({ next }) =>
      next({ context: { db: {}, user: { id: 'user' } } }),
    ),
  }
})
vi.mock('../../server/sentry.ts', () => ({ captureServerError: vi.fn() }))
const status = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-start/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-start/server')>()),
  setResponseStatus: status,
}))

const sibling = (dir: string, name: string) => realpathSync(join(dirname(realpathSync(dir)), name))
const core = sibling('node_modules/@tanstack/react-start', 'start-client-core')
const load = (dir: string, file: string) => import(pathToFileURL(join(dir, file)).href)
const [{ runWithStartContext }, { getDefaultSerovalPlugins }, seroval] = await Promise.all([
  load(sibling(core, 'start-storage-context'), 'dist/esm/index.js'),
  load(core, 'dist/esm/getDefaultSerovalPlugins.js'),
  load(sibling(core, '../seroval'), 'dist/index.js'),
])
const { startInstance } = await import('../../start.ts')
const { submitMeme } = await import('./generate.functions.ts')
const { validateMemeUpload } =
  await vi.importActual<typeof import('./generate.server.ts')>('./generate.server.ts')

const input = {
  memeId: 'dance',
  fileId: '019bb460-a610-7000-8000-000000000002',
  rightsConfirmed: true,
}

async function received(data: unknown) {
  const startOptions = await startInstance.getOptions()
  const context = {
    request: new Request('https://example.test/_serverFn', { method: 'POST' }),
    contextAfterGlobalMiddlewares: {},
    startOptions,
  }
  return runWithStartContext(context, async () => {
    const plugins = getDefaultSerovalPlugins()
    const { error } = await (
      submitMeme as unknown as {
        __executeServer(options: object): Promise<{ error?: unknown }>
      }
    ).__executeServer({ data, context: {} })
    const sent = JSON.stringify(await seroval.toCrossJSONAsync({ error }, { plugins }))
    return seroval.fromCrossJSON(JSON.parse(sent), { plugins, refs: new Map() }).error
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  submit.mockReset()
  status.mockClear()
})

it('生成关闭', async () => {
  vi.stubGlobal('__MEME_GENERATION__', 'closed')
  expect(await received(input)).toEqual({
    code: 'GENERATION_CLOSED',
    message: expect.any(String),
  })
  expect(status).toHaveBeenCalledWith(503)
})

it('入参错误', async () => {
  expect(await received({ junk: true })).toEqual({
    code: 'INVALID_REQUEST',
    message: 'Check your request details and try again.',
  })
  expect(status).toHaveBeenCalledWith(400)
})

it('积分不足原样返回', async () => {
  submit.mockRejectedValue(insufficientCreditsError(30, 5))
  expect(await received(input)).toEqual({
    code: 'INSUFFICIENT_CREDITS',
    message: insufficientCreditsError(30, 5).message,
    details: { estimatedCredits: 30, availableCredits: 5 },
  })
  expect(status).toHaveBeenCalledWith(402)
})

it('上传拒绝', async () => {
  submit.mockImplementation(async () =>
    validateMemeUpload(
      { reviewStatus: 'blocked', purpose: 'upload', mime: 'image/png', userId: 'user' },
      'user',
    ),
  )
  expect(await received(input)).toEqual({
    code: 'UPLOAD_BLOCKED',
    message: expect.stringContaining('did not pass review'),
    details: { reason: 'unsure' },
  })
  expect(status).toHaveBeenCalledWith(422)
})
