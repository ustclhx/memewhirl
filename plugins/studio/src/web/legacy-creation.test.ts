import { expect, it, vi } from 'vitest'
import { Route as studioPage } from '../../routes/app/$slug/studio/index.tsx'
import { Route as remix } from '../../routes/gallery/remix.$slug.ts'
import { submitStudio } from './submit.functions.ts'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  createFileRoute: (path: string) => (options: object) => ({ options: { ...options, path } }),
}))
vi.mock('@memewhirl/plugin-media/submit.server', () => ({}))
vi.mock('@web/server/middleware.ts', () => ({ withWorkspace: undefined }))
vi.mock('@web/server/feature-gates.ts', () => ({ withBilling: undefined }))
vi.mock('@tanstack/react-start', () => ({
  createMiddleware: () => ({ server: (fn: () => void) => fn }),
  createServerFn: () => {
    let middleware: (() => void)[] = []
    const build = {
      middleware: (value: (() => void)[]) => {
        middleware = value
        return build
      },
      inputValidator: () => build,
      handler: (run: () => unknown) => async () => {
        for (const gate of middleware) gate()
        return run()
      },
    }
    return build
  },
}))

it.each([
  ['GET', '/app/$slug/studio/', studioPage],
  ['GET', '/gallery/remix/$slug', remix],
] as const)('%s %s 在认证和业务处理前返回 404', async (_method, path, route) => {
  expect(route.options).toMatchObject({ path })
  const handlers = route.options.server?.handlers as { GET: () => Response }
  const response = handlers.GET()
  expect(response?.status).toBe(404)
})

it('Studio 自由提示词 Server Function 在读取工作区和扣分前返回 404', async () => {
  await expect(
    submitStudio({
      data: { slug: 'private', mode: 'video', modelKey: 'fixture', prompt: 'custom', params: {} },
    }),
  ).rejects.toMatchObject({ status: 404 })
})
