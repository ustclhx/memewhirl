import type { CreateAuthDeps } from '@memewhirl/auth'
import type { Database } from '@memewhirl/db'
import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  template: {
    billing: { enabled: false },
    credits: { enabled: false },
    ai: { text: { enabled: false } },
  },
  auth: vi.fn((_env: unknown, _db: unknown, deps: CreateAuthDeps) => deps),
  grant: vi.fn(),
  status: vi.fn(),
}))
vi.mock('./template-config.ts', () => ({ templateConfig: mocks.template }))
vi.mock('@memewhirl/auth', () => ({ createAuth: mocks.auth }))
vi.mock('@memewhirl/billing', () => ({ grantSignupBonus: mocks.grant }))
vi.mock('@tanstack/react-start/server', () => ({ setResponseStatus: mocks.status }))
vi.mock('@tanstack/react-start', () => ({
  createMiddleware: () => ({ server: (handler: unknown) => handler }),
}))

import { createWebAuth } from './auth.ts'
import { requireAiText, requireFeature, withAiText } from './feature-gates.ts'
import { resolveWorkspaceMaxSeats } from './workspace-data.ts'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.template.billing.enabled = false
  mocks.template.credits.enabled = false
  mocks.template.ai.text.enabled = false
})

it('resolves workspace membership seats without billing plans or seed when billing is disabled', async () => {
  const sql = {
    unsafe: vi.fn(() => {
      throw new Error('Billing tables must not be read')
    }),
  }
  await expect(resolveWorkspaceMaxSeats('workspace', sql)).resolves.toBeNull()
  expect(sql.unsafe).not.toHaveBeenCalled()
})

it('keeps authentication configured and skips default credit grants after email verification', async () => {
  const deps = createWebAuth(
    { APP_URL: 'https://example.test', BETTER_AUTH_SECRET: 'fixture' },
    {} as Database,
    { sendEmail: vi.fn(), clientIp: '192.0.2.15' },
  ) as unknown as CreateAuthDeps
  expect(deps.config).toBe(mocks.template)
  await deps.onEmailVerified?.({ id: 'user', email: 'user@example.test' })
  expect(mocks.grant).not.toHaveBeenCalled()
  mocks.template.credits.enabled = true
  await deps.onEmailVerified?.({ id: 'user', email: 'user@example.test' })
  expect(mocks.grant).toHaveBeenCalledWith(
    expect.objectContaining({ networkHash: expect.stringMatching(/^[0-9a-f]{64}$/) }),
  )
})

it('denies disabled billing and credits entrypoints with 404', () => {
  for (const feature of ['billing', 'credits'] as const) {
    expect(() => requireFeature(feature)).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND', status: 404 }),
    )
    mocks.template[feature].enabled = true
    expect(() => requireFeature(feature)).not.toThrow()
  }
})

it('denies text chat entrypoints with 404 unless both billing and ai.text are enabled', () => {
  const denied = expect.objectContaining({ code: 'NOT_FOUND', status: 404 })
  expect(() => requireAiText()).toThrow(denied)
  // 只开计费（本项目第一版：只做视频）：文字对话入口仍不存在
  mocks.template.billing.enabled = true
  expect(() => requireAiText()).toThrow(denied)
  mocks.template.ai.text.enabled = true
  expect(() => requireAiText()).not.toThrow()
  mocks.template.billing.enabled = false
  expect(() => requireAiText()).toThrow(denied)
})

it('server function middleware sets HTTP 404 before rejecting when text chat is disabled', async () => {
  const next = vi.fn(async () => 'ok')
  const middleware = withAiText as unknown as (input: { next: typeof next }) => Promise<unknown>
  await expect(middleware({ next })).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })
  // 响应状态是 404，而不是 200 里带错误
  expect(mocks.status).toHaveBeenCalledWith(404)
  expect(next).not.toHaveBeenCalled()
  mocks.template.billing.enabled = true
  mocks.template.ai.text.enabled = true
  mocks.status.mockClear()
  await expect(middleware({ next })).resolves.toBe('ok')
  expect(mocks.status).not.toHaveBeenCalled()
})
