import { MEME_TERMS_VERSION } from '@memewhirl/config'
import type { Database } from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import type { Storage } from '@memewhirl/storage'
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  freshSession: vi.fn(),
  membership: vi.fn(),
  download: vi.fn(),
  sharedDownload: vi.fn(),
  declare: vi.fn(),
  complete: vi.fn(),
}))
vi.mock('@memewhirl/auth', () => ({ requireFreshSession: mocks.freshSession }))
vi.mock('@memewhirl/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@memewhirl/db')>()),
  scoped: () => ({ select: () => ({ limit: mocks.membership }) }),
}))
vi.mock('@memewhirl/storage', () => ({
  getFileDownload: mocks.download,
  getSharedFileDownload: mocks.sharedDownload,
  declareUpload: mocks.declare,
  completeUpload: mocks.complete,
}))
vi.mock('./middleware.ts', () => ({ withFileWorkspace: {} }))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({
    middleware: () => ({
      inputValidator: () => ({ handler: (handler: unknown) => handler }),
    }),
  }),
}))

import { completeFileUpload, declareFileUpload } from './files.functions.ts'
import {
  handleFileComplete,
  handleFileDownload,
  handleFileUpload,
  handleSharedFileDownload,
} from './http.ts'

const workspaceId = '019bb460-a610-7000-8000-000000000001'
const consent = { rightsConfirmed: true, version: MEME_TERMS_VERSION }
const fileId = '019bb460-a610-7000-8000-000000000002'
const userId = '019bb460-a610-7000-8000-000000000003'
const findWorkspace = vi.fn()
const deps = {
  db: { query: { organization: { findFirst: findWorkspace } } } as unknown as Database,
  auth: {
    $context: Promise.resolve({ secret: 'fixture', authCookies: { sessionToken: { name: 's' } } }),
  },
  files: { available: true as const, value: {} as Storage },
}
const downloadUrl = 'https://files.example.test/signed-download'
const request = () =>
  new Request(`https://example.test/api/files/${fileId}?workspaceId=${workspaceId}`)
const post = (body: unknown) =>
  new Request('https://example.test/api/files/uploads', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.freshSession.mockResolvedValue({ user: { id: userId }, session: {} })
  findWorkspace.mockResolvedValue({ id: workspaceId, isPersonal: true, deletedAt: null })
  mocks.membership.mockResolvedValue([{ userId }])
  mocks.download.mockResolvedValue(downloadUrl)
  mocks.sharedDownload.mockResolvedValue(downloadUrl)
})

it('hides downloads from removed members without issuing a signed URL', async () => {
  mocks.membership.mockResolvedValue([])
  const response = await handleFileDownload(request(), fileId, deps)
  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } })
  expect(mocks.download).not.toHaveBeenCalled()
})

it('returns the same 404 for revoked sessions without reading the workspace', async () => {
  mocks.freshSession.mockRejectedValue(
    new AppError('SESSION_REQUIRED', 'Sign in required', { status: 401 }),
  )
  const response = await handleFileDownload(request(), fileId, deps)
  expect(response.status).toBe(404)
  expect(findWorkspace).not.toHaveBeenCalled()
  expect(mocks.download).not.toHaveBeenCalled()
})

it('hides files from soft deleted spaces even when membership remains', async () => {
  findWorkspace.mockResolvedValue({ id: workspaceId, isPersonal: true, deletedAt: new Date() })
  expect((await handleFileDownload(request(), fileId, deps)).status).toBe(404)
  expect(mocks.download).not.toHaveBeenCalled()
})

it('redirects current members to the signed URL without caching authorization', async () => {
  const response = await handleFileDownload(request(), fileId, deps)
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe(downloadUrl)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(mocks.download).toHaveBeenCalledWith(deps.db, deps.files.value, { workspaceId, fileId })
})

it('requests an attachment signature for explicit downloads after checking membership', async () => {
  const response = await handleFileDownload(
    new Request(`${request().url}&download=1`),
    fileId,
    deps,
  )
  expect(response.status).toBe(302)
  expect(mocks.download).toHaveBeenCalledWith(deps.db, deps.files.value, {
    workspaceId,
    fileId,
    download: true,
  })
})

it('reads public shares on every request and returns 404 as soon as storage reports revocation', async () => {
  const token = '019bb460-a610-7000-8000-000000000004'
  const first = await handleSharedFileDownload(token, deps)
  expect(first.status).toBe(302)
  expect(first.headers.get('cache-control')).toBe('no-store')
  mocks.sharedDownload.mockRejectedValueOnce(
    new AppError('NOT_FOUND', 'Not found', { status: 404 }),
  )
  const revoked = await handleSharedFileDownload(token, deps)
  expect(revoked.status).toBe(404)
  expect(revoked.headers.get('cache-control')).toBe('no-store')
  expect(mocks.sharedDownload).toHaveBeenCalledTimes(2)
  expect(mocks.freshSession).not.toHaveBeenCalled()
})

it('returns upload headers unchanged so clients preserve the signed conditional PUT', async () => {
  const declaration = {
    fileId,
    uploadUrl: 'https://files.example.test/upload',
    headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' },
    expiresIn: 600,
  }
  mocks.declare.mockResolvedValueOnce(declaration)
  const response = await handleFileUpload(
    post({
      ...consent,
      workspaceId,
      mime: 'image/png',
      size: 1024,
      userId: fileId,
      fileId: userId,
    }),
    deps,
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual(declaration)
  expect(mocks.declare.mock.calls[0]?.[2]).toEqual({
    ...consent,
    workspaceId,
    userId,
    mime: 'image/png',
    size: 1024,
  })
})

it.each([
  ...['video/mp4', 'video/webm', 'audio/mpeg', 'image/gif', 'image/svg+xml'].map((mime) => ({
    input: { mime, ...consent },
    code: 'FILE_TYPE_NOT_ALLOWED',
    status: 400,
  })),
  { input: {}, code: 'RIGHTS_NOT_CONFIRMED', status: 400 },
  {
    input: { version: MEME_TERMS_VERSION, rightsConfirmed: false },
    code: 'RIGHTS_NOT_CONFIRMED',
    status: 400,
  },
  { input: { rightsConfirmed: true }, code: 'TERMS_NOT_ACCEPTED', status: 409 },
  { input: { rightsConfirmed: true, version: 'v1' }, code: 'TERMS_NOT_ACCEPTED', status: 409 },
])(
  'refuses an invalid HTTP or RPC declaration before creating a file or signing: $input',
  async ({ input, code, status }) => {
    const { declareUpload } =
      await vi.importActual<typeof import('@memewhirl/storage')>('@memewhirl/storage')
    mocks.declare.mockImplementationOnce(declareUpload).mockImplementationOnce(declareUpload)
    const transaction = vi.fn()
    const presignUpload = vi.fn()
    const db = { ...deps.db, transaction } as unknown as Database
    const storage = { presignUpload } as unknown as Storage
    const data = { workspaceId, mime: 'image/jpeg', size: 100, filename: 'cartoon.png', ...input }
    const result = await handleFileUpload(post(data), {
      ...deps,
      db,
      files: { available: true, value: storage },
    })
    expect(result.status).toBe(status)
    expect(await result.json()).toMatchObject({ error: { code } })
    const context = { db, storage, user: { id: userId }, workspace: { id: workspaceId } }
    const call = declareFileUpload as unknown as (input: {
      context: typeof context
      data: typeof data
    }) => Promise<unknown>
    await expect(call({ context, data })).rejects.toMatchObject({ code })
    expect(presignUpload).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
  },
)

it('preserves confirmation failures after storage rejects the real object size', async () => {
  mocks.complete.mockRejectedValueOnce(
    new AppError('UPLOAD_MISMATCH', 'Upload does not match declaration'),
  )
  const response = await handleFileComplete(post({ workspaceId }), fileId, deps)
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({
    error: { code: 'UPLOAD_MISMATCH', message: 'Upload does not match declaration' },
  })
})

it('passes only the filename to mock review and preserves the public block reason', async () => {
  const reason = { reason: 'minor' }
  mocks.complete.mockRejectedValueOnce(
    new AppError('UPLOAD_BLOCKED', 'Try another image or appeal at /report.', {
      status: 422,
      details: reason,
      publicDetails: reason,
    }),
  )
  const config = {
    MEDIA_MOCK: undefined,
    MODERATION_PROMPT: 'server-prompt-fixture',
    MODERATION_CONFIG: 'server-config-fixture',
  }
  const response = await handleFileComplete(
    post({
      workspaceId,
      filename: 'mock-block-minor.png',
      MEDIA_MOCK: 'enabled',
      MODERATION_PROMPT: 'client-prompt-fixture',
      MODERATION_CONFIG: 'client-config-fixture',
      userId: fileId,
    }),
    fileId,
    { ...deps, config },
  )
  expect(response.status).toBe(422)
  expect(await response.json()).toMatchObject({
    error: { code: 'UPLOAD_BLOCKED', details: reason },
  })
  expect(mocks.complete).toHaveBeenCalledWith(
    deps.db,
    deps.files.value,
    {
      workspaceId,
      userId,
      fileId,
      filename: 'mock-block-minor.png',
    },
    expect.objectContaining(config),
  )
  expect(mocks.complete.mock.calls[0]?.[3]).not.toHaveProperty('SENTRY_ENVIRONMENT')
})

it('refuses unavailable Node file operations before reading auth or database or writing files', async () => {
  const unavailable = {
    files: { available: false as const },
    get db(): Database {
      throw new Error('Database must not be accessed')
    },
    get auth(): never {
      throw new Error('Auth must not be accessed')
    },
  }
  const responses = await Promise.all([
    handleFileUpload(post({ ...consent, workspaceId, mime: 'image/png', size: 1024 }), unavailable),
    handleFileComplete(post({ workspaceId }), fileId, unavailable),
    handleFileDownload(request(), fileId, unavailable),
    handleSharedFileDownload('019bb460-a610-7000-8000-000000000004', unavailable),
  ])
  for (const response of responses) {
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { code: 'CAPABILITY_UNAVAILABLE' } })
  }
  expect(mocks.freshSession).not.toHaveBeenCalled()
  expect(mocks.declare).not.toHaveBeenCalled()
  expect(mocks.complete).not.toHaveBeenCalled()
  expect(mocks.download).not.toHaveBeenCalled()
  expect(mocks.sharedDownload).not.toHaveBeenCalled()
})

it('refuses uploads and image review while meme generation is closed, before auth, file records, signing or review', async () => {
  vi.stubGlobal('__MEME_GENERATION__', 'closed')
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const closedDeps = {
    files: { available: true as const, value: {} as Storage },
    get db(): Database {
      throw new Error('Database must not be accessed')
    },
    get auth(): never {
      throw new Error('Auth must not be accessed')
    },
  }
  const responses = await Promise.all([
    handleFileUpload(post({ ...consent, workspaceId, mime: 'image/png', size: 1024 }), closedDeps),
    handleFileComplete(post({ workspaceId }), fileId, closedDeps),
  ])
  for (const response of responses) {
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { code: 'GENERATION_CLOSED' } })
  }
  const context = { user: { id: userId }, workspace: { id: workspaceId } }
  for (const fn of [declareFileUpload, completeFileUpload]) {
    const call = fn as unknown as (input: { context: unknown; data: unknown }) => unknown
    expect(() =>
      call({ context, data: { ...consent, workspaceId, fileId, mime: 'image/png', size: 1 } }),
    ).toThrow(expect.objectContaining({ code: 'GENERATION_CLOSED', status: 503 }))
  }
  expect(mocks.freshSession).not.toHaveBeenCalled()
  expect(mocks.declare).not.toHaveBeenCalled()
  expect(mocks.complete).not.toHaveBeenCalled()
})
