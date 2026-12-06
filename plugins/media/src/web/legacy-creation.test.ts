import { expect, it, vi } from 'vitest'
import { Route as mediaTasks } from '../../routes/api/ai/tasks.ts'
import { Route as publicTasks } from '../../routes/api/v1/tasks.ts'
import { Route as mediaPage } from '../../routes/app/$slug/media/new.tsx'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  createFileRoute: (path: string) => (options: object) => ({ options: { ...options, path } }),
}))
vi.mock('@web/features/ai/runtime.ts', () => ({ getAiHttpDeps: vi.fn() }))
vi.mock('./media-tasks.ts', () => ({ handleMediaList: vi.fn() }))

it.each([
  ['POST', '/api/ai/tasks', mediaTasks],
  ['POST', '/api/v1/tasks', publicTasks],
  ['GET', '/app/$slug/media/new', mediaPage],
] as const)('%s %s 在认证和业务处理前返回 404', async (method, path, route) => {
  expect(route.options).toMatchObject({ path })
  const handlers = route.options.server?.handlers as Record<
    string,
    (ctx: { request: Request }) => Response
  >
  const request = new Request(new URL(path.replace('$slug', 'my-workspace'), 'https://app.test'), {
    method,
    ...(method === 'POST' && { body: JSON.stringify({ prompt: 'custom prompt' }) }),
  })
  const response = handlers[method]?.({ request })
  expect(response?.status).toBe(404)
})
