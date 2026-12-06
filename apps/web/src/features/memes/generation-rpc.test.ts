import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

// 真实的 Server Function 中间件链（createServerFn 的 __executeServer）：不替换 createServerFn 与各中间件，
// 只替换请求级运行时。运行时的每次读取都会记下来，用来证明关闭时会话、绑定与数据库一项都没碰。
const touched: string[] = []
vi.mock('../../server/runtime.ts', () => ({
  getWebRuntime: () =>
    new Proxy(
      {},
      {
        get(_target, key) {
          touched.push(String(key))
          // 文件与媒体绑定都缺失：开放时由原有的绑定检查拒绝
          if (key === 'files') return { available: false }
          if (key === 'plugins') return {}
          throw new Error(`runtime.${String(key)} is not available in this test`)
        },
      },
    ),
  pluginUnavailable: () => true,
}))
const status = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-start/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-start/server')>()),
  setResponseStatus: status,
  getRequest: () => new Request('https://example.test/_serverFn', { method: 'POST' }),
}))

// Start 的请求上下文：按 pnpm 布局取 react-start 实际使用的同一份存储模块
const sibling = (dir: string, name: string) => realpathSync(join(dirname(realpathSync(dir)), name))
const storage = sibling(
  sibling('node_modules/@tanstack/react-start', 'start-client-core'),
  'start-storage-context',
)
const { runWithStartContext } = (await import(
  pathToFileURL(join(storage, 'dist/esm/index.js')).href
)) as { runWithStartContext: <T>(context: unknown, fn: () => T) => Promise<T> }

const { submitMeme } = await import('./generate.functions.ts')
const { declareFileUpload, completeFileUpload } = await import('../files/files.functions.ts')

type ServerFn = {
  __executeServer(opts: { data: unknown; context: object }): Promise<{ error?: unknown }>
}
function call(fn: unknown, data: unknown) {
  return runWithStartContext(
    {
      request: new Request('https://example.test/_serverFn', { method: 'POST' }),
      contextAfterGlobalMiddlewares: {},
    },
    () => (fn as ServerFn).__executeServer({ data, context: {} }),
  )
}

const workspaceId = '019bb460-a610-7000-8000-000000000001'
const fileId = '019bb460-a610-7000-8000-000000000002'
const entries = [
  ['submitMeme', submitMeme, { memeId: 'dance', fileId, rightsConfirmed: true }],
  [
    'declareFileUpload',
    declareFileUpload,
    { workspaceId, mime: 'image/png', size: 10, rightsConfirmed: true, version: 'v' },
  ],
  ['completeFileUpload', completeFileUpload, { workspaceId, fileId }],
] as const

afterEach(() => {
  vi.unstubAllGlobals()
  touched.length = 0
  status.mockClear()
})

describe('真实生成开关在 Server Function 中间件链的最前面', () => {
  it.each(entries)(
    '%s：关闭时先于会话、文件与媒体绑定检查和输入校验返回 GENERATION_CLOSED（503）',
    async (_name, fn, data) => {
      vi.stubGlobal('__MEME_GENERATION__', 'closed')
      const { error } = await call(fn, data)
      expect(error).toMatchObject({ code: 'GENERATION_CLOSED' })
      expect(status).toHaveBeenCalledWith(503)
      expect(touched).toEqual([])
      // 输入不合法时同样先报关闭
      expect((await call(fn, { junk: true })).error).toMatchObject({ code: 'GENERATION_CLOSED' })
    },
    30_000,
  )

  it.each(entries)(
    '%s：开放时照旧继续后面的中间件（绑定缺失由原有检查拒绝）',
    async (name, fn, data) => {
      const { error } = await call(fn, data)
      expect(error).not.toMatchObject({ code: 'GENERATION_CLOSED' })
      expect(touched.length).toBeGreaterThan(0)
      if (name !== 'submitMeme') expect(error).toMatchObject({ code: 'CAPABILITY_UNAVAILABLE' })
    },
    30_000,
  )
})
