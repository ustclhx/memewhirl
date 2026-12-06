import { env } from 'cloudflare:workers'
import { MEME_TERMS_VERSION } from '@memewhirl/config'
import {
  aiTask,
  contentModerationLog,
  createDb,
  file,
  member,
  memePhotoConsentFor,
  organization,
  scoped,
  user,
  userConsent,
} from '@memewhirl/db'
import { newId } from '@memewhirl/shared'
import { BULK_JOB_TIME_FLOOR } from '@memewhirl/shared/bulk-job'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCloudflareStorage, FILES_BUCKETS, type StorageEnv } from '../src/cloudflare/index.ts'
import {
  cleanupFiles,
  completeUpload,
  createFileShare,
  declareUpload,
  FILES_CLEANUP_WORKSPACE_CAP,
  getFileDownload,
  getSharedFileDownload,
  getStorageUsage,
  MAX_UPLOAD_BYTES,
  revokeFileShare,
} from '../src/index.ts'

import { fixtureConfig } from './moderation-config.fixture.ts'

declare module 'cloudflare:workers' {
  namespace Cloudflare {
    interface Env {
      HYPERDRIVE: Hyperdrive
      FILES: R2Bucket
    }
  }
}

const db = createDb(env.HYPERDRIVE)
const storageEnv = {
  FILES: env.FILES,
  R2_ACCOUNT_ID: '00000000000000000000000000000000',
  R2_FILES_BUCKET: FILES_BUCKETS[0],
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
} satisfies StorageEnv
const storage = createCloudflareStorage(storageEnv)
let ws: string
let otherWs: string
let userId: string
let objectKeys: string[]
beforeEach(async () => {
  ws = newId()
  otherWs = newId()
  userId = newId()
  objectKeys = []
  await db.insert(user).values({ id: userId, name: 'Storage', email: `${userId}@example.test` })
  await db.insert(organization).values([
    { id: ws, name: 'Storage', slug: ws },
    { id: otherWs, name: 'Other', slug: otherWs },
  ])
  await db.insert(member).values({ id: newId(), organizationId: ws, userId, role: 'owner' })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await storageEnv.FILES.delete(objectKeys)
  await db.delete(file).where(inArray(file.workspaceId, [ws, otherWs]))
  await db.delete(aiTask).where(inArray(aiTask.workspaceId, [ws, otherWs]))
  await db.delete(member).where(inArray(member.organizationId, [ws, otherWs]))
  await db.delete(organization).where(inArray(organization.id, [ws, otherWs]))
  await db.delete(userConsent).where(eq(userConsent.userId, userId))
  await db.delete(user).where(eq(user.id, userId))
})
afterAll(() => db.$client.end())

const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPZkAAAAASUVORK5CYII=',
  ),
  (character) => character.charCodeAt(0),
)

const reviewConfig = {
  MODERATION_CONFIG: fixtureConfig,
  MODERATION_PROMPT: 'integration-test fixture',
}
const mockReviewConfig = { ...reviewConfig, MEDIA_MOCK: 'enabled' }
const consent = { rightsConfirmed: true, version: MEME_TERMS_VERSION }

async function upload(bytes = png, size = bytes.length) {
  const mime = 'image/png'
  const declaration = await declareUpload(db, storage, {
    ...consent,
    workspaceId: ws,
    userId,
    mime,
    size,
  })
  const row = await scoped(db, ws).findById(file, declaration.fileId)
  objectKeys.push(row.r2Key)
  await storageEnv.FILES.put(row.r2Key, bytes, {
    httpMetadata: { contentType: mime },
  })
  return row
}
async function fixture(options: {
  workspaceId?: string
  size?: number
  status?: 'pending' | 'ready'
  purpose?: 'upload' | 'ai_output'
  mime?: string
  createdAt?: Date
  deletedAt?: Date
}) {
  const id = newId()
  const workspaceId = options.workspaceId ?? ws
  const r2Key = `ws/${workspaceId}/${id}`
  objectKeys.push(r2Key)
  await storageEnv.FILES.put(r2Key, 'fixture', { httpMetadata: { contentType: 'image/png' } })
  await scoped(db, workspaceId).insert(file, {
    id,
    r2Key,
    userId,
    mime: 'image/png',
    purpose: 'upload',
    status: 'ready',
    size: 7,
    ...options,
  })
  return { id, r2Key }
}

it('a late queue signal cannot replace a newer generation', async () => {
  const bucket = env.FILES
  const delayed = createCloudflareStorage({
    FILES: {
      head: bucket.head.bind(bucket),
      get: bucket.get.bind(bucket),
      async put(key: string, body: string, options: R2PutOptions) {
        // 两个事务交错：前一个事务的写入结果未知，后一个事务先成功。
        await bucket.put(key, 'new-generation')
        return bucket.put(key, body, options)
      },
    } as unknown as R2Bucket,
  }).memeQueueActivity
  const activity = storage.memeQueueActivity
  if (!activity || !delayed) throw new Error('Expected R2 queue activity')
  await activity.put('latest', 'previous-generation')
  await expect(delayed.put('latest', 'late-generation')).rejects.toThrow()
  expect(await activity.get('latest')).toBe('new-generation')
})

describe('upload confirmation and quota', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])(
    'signs a user upload declared as %s and creates a pending file',
    async (mime) => {
      const signer = {
        ...storage,
        async presignUpload(key: string, contentType: string) {
          const [pending] = await scoped(db, ws).select(file, { where: eq(file.r2Key, key) })
          if (!pending) throw new Error('The file must exist before signing')
          const receipt = await db.query.userConsent.findFirst({
            where: memePhotoConsentFor(userId, pending.id, MEME_TERMS_VERSION),
          })
          expect(receipt?.acceptedAt).toBeInstanceOf(Date)
          return storage.presignUpload(key, contentType)
        },
      }
      const declaration = await declareUpload(db, signer, {
        ...consent,
        workspaceId: ws,
        userId,
        mime,
        size: 1,
      })
      expect(declaration.headers['Content-Type']).toBe(mime)
      expect(await scoped(db, ws).findById(file, declaration.fileId)).toMatchObject({
        purpose: 'upload',
        status: 'pending',
        mime,
      })
    },
  )

  it('rejects disallowed types, oversized declarations and exhausted quota before inserting pending files', async () => {
    const input = { ...consent, workspaceId: ws, userId, mime: 'image/png', size: 1 }
    await expect(declareUpload(db, storage, { ...input, mime: 'text/html' })).rejects.toMatchObject(
      { code: 'FILE_TYPE_NOT_ALLOWED' },
    )
    await expect(
      declareUpload(db, storage, { ...input, size: MAX_UPLOAD_BYTES + 1 }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' })
    await fixture({ size: 5 * 1024 ** 3 })
    await expect(declareUpload(db, storage, input)).rejects.toMatchObject({
      code: 'UPGRADE_REQUIRED',
    })
    expect(await scoped(db, ws).count(file, eq(file.status, 'pending'))).toBe(0)
  })

  it('refuses an old image before reading its object or requesting review, even with other consent records', async () => {
    const legacy = await fixture({ status: 'pending' })
    await db.insert(userConsent).values([
      { userId, version: MEME_TERMS_VERSION },
      { userId, fileId: legacy.id, version: 'v1' },
      { userId, fileId: newId(), version: MEME_TERMS_VERSION },
    ])
    const head = vi.fn(storage.head)
    const run = vi.fn()
    await expect(
      completeUpload(
        db,
        { ...storage, head },
        { workspaceId: ws, userId, fileId: legacy.id },
        { run },
      ),
    ).rejects.toMatchObject({ code: 'TERMS_NOT_ACCEPTED' })
    expect(head).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
    expect(await scoped(db, ws).count(contentModerationLog)).toBe(0)
    expect(await scoped(db, ws).findById(file, legacy.id)).toMatchObject({
      status: 'pending',
      reviewStatus: null,
    })
  })

  it('deletes an object larger than its declaration and leaves it inaccessible and outside quota', async () => {
    const row = await upload(new Uint8Array(200), 100)
    await expect(
      completeUpload(db, storage, { workspaceId: ws, fileId: row.id }),
    ).rejects.toMatchObject({ code: 'UPLOAD_MISMATCH' })
    expect(await storageEnv.FILES.head(row.r2Key)).toBeNull()
    expect((await scoped(db, ws).findById(file, row.id)).deletedAt).not.toBeNull()
    expect(await getStorageUsage(db, ws)).toBe(0)
    await expect(
      getFileDownload(db, storage, { workspaceId: ws, fileId: row.id }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it.each(['text/html', null])(
    'deletes an object whose stored MIME is %s rather than its declaration',
    async (mime) => {
      const row = await upload()
      await storageEnv.FILES.put(row.r2Key, png, {
        ...(mime ? { httpMetadata: { contentType: mime } } : {}),
      })
      await expect(
        completeUpload(db, storage, { workspaceId: ws, fileId: row.id }),
      ).rejects.toMatchObject({ code: 'UPLOAD_MISMATCH' })
      expect(await storageEnv.FILES.head(row.r2Key)).toBeNull()
    },
  )

  it('publishes only approved image bytes, removes blocked uploads and counts repeated confirmation once', async () => {
    const tenant = scoped(db, ws)
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    const options = { ...mockReviewConfig, run: vi.fn() }
    const approved = await upload()
    const previouslyDeclared = await upload()
    const submit = (row: typeof approved, filename: string) =>
      completeUpload(db, storage, { workspaceId: ws, fileId: row.id, userId, filename }, options)
    const results = await Promise.all([submit(approved, 'pet.png'), submit(approved, 'pet.png')])
    expect(results.every((row) => row.status === 'ready' && row.reviewStatus === 'approved')).toBe(
      true,
    )
    expect(await tenant.count(contentModerationLog)).toBe(1)
    for (let i = 0; i < 5; i++) {
      const row = await upload()
      const [first, second] = await Promise.allSettled([
        submit(row, 'mock-block-public-figure.png'),
        submit(row, 'mock-block-public-figure.png'),
      ])
      expect([first, second]).toContainEqual(
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({
            code: 'UPLOAD_BLOCKED',
            details: { reason: 'public_figure' },
          }),
        }),
      )
      expect(await storage.head(row.r2Key)).toBeNull()
      await expect(tenant.findById(file, row.id)).rejects.toMatchObject({ status: 404 })
    }
    expect(
      await tenant.count(contentModerationLog, eq(contentModerationLog.reason, 'public_figure')),
    ).toBe(5)
    await expect(
      declareUpload(db, storage, {
        ...consent,
        workspaceId: otherWs,
        userId,
        mime: 'image/png',
        size: png.length,
      }),
    ).rejects.toMatchObject({ code: 'MODERATION_COOLDOWN', status: 429 })
    await expect(submit(previouslyDeclared, 'another.png')).rejects.toMatchObject({
      code: 'MODERATION_COOLDOWN',
      status: 429,
    })
    expect(await getStorageUsage(db, ws)).toBe(png.length)
    expect(options.run).not.toHaveBeenCalled()
  })

  it('logs and removes unavailable uploads without counting them toward the cooldown', async () => {
    const tenant = scoped(db, ws)
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    async function confirm(filename: string, mock: boolean) {
      const row = await upload()
      const options = mock ? mockReviewConfig : reviewConfig
      return completeUpload(
        db,
        storage,
        { workspaceId: ws, fileId: row.id, userId, filename },
        options,
      )
    }
    // 旧真人判定不能证明违反现行规则；随后第四次内容命中和一次故障仍不触发冷却。
    await tenant.insert(contentModerationLog, {
      id: newId(),
      userId,
      stage: 'upload',
      reason: 'real_person',
    })
    for (const reason of ['public-figure', 'adult', 'minor', 'intimate']) {
      await expect(confirm(`mock-block-${reason}.png`, true)).rejects.toMatchObject({
        code: 'UPLOAD_BLOCKED',
      })
    }
    await expect(confirm('service-down.png', false)).rejects.toMatchObject({
      code: 'UPLOAD_BLOCKED',
      details: { reason: 'unavailable' },
    })
    expect(
      await tenant.count(contentModerationLog, eq(contentModerationLog.reason, 'unavailable')),
    ).toBe(1)
    expect(await tenant.count(file)).toBe(0)
    await expect(confirm('pet.png', true)).resolves.toMatchObject({ reviewStatus: 'approved' })
    await expect(confirm('mock-block-unsure.png', true)).rejects.toMatchObject({
      details: { reason: 'unsure' },
    })
    await expect(confirm('later.png', true)).rejects.toMatchObject({ code: 'MODERATION_COOLDOWN' })
  })

  it('records an unsure block and removes the upload when the private configuration is missing', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    const row = await upload()
    const run = vi.fn()
    await expect(
      completeUpload(
        db,
        storage,
        { workspaceId: ws, fileId: row.id, userId },
        {
          MEDIA_MOCK: 'enabled',
          MODERATION_PROMPT: 'integration-test fixture',
          run,
        },
      ),
    ).rejects.toMatchObject({ code: 'UPLOAD_BLOCKED', details: { reason: 'unsure' } })
    expect(run).not.toHaveBeenCalled()
    expect(await scoped(db, ws).findById(contentModerationLog, row.id)).toMatchObject({
      reason: 'unsure',
    })
    expect(await storage.head(row.r2Key)).toBeNull()
    await expect(scoped(db, ws).findById(file, row.id)).rejects.toMatchObject({ status: 404 })
  })

  it('passes the configured prompt through upload confirmation and the model retry', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'production')
    const row = await upload()
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('Unsupported json_schema'))
      .mockResolvedValueOnce({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                public_figure: false,
                minor_present: false,
                sexual_or_nudity: false,
                intimate_imagery: false,
                confidence: 1,
              }),
            },
          },
        ],
      })
    const prompt = `test fixture ${newId()}`
    await expect(
      completeUpload(
        db,
        storage,
        { workspaceId: ws, fileId: row.id, userId },
        {
          ...reviewConfig,
          MODERATION_PROMPT: prompt,
          run,
        },
      ),
    ).resolves.toMatchObject({ reviewStatus: 'approved' })
    expect(run).toHaveBeenCalledTimes(2)
    for (const [, input] of run.mock.calls) {
      expect(input.messages).toContainEqual({ role: 'system', content: prompt })
    }
  })

  it('preserves the block and its reason when deletion fails, then reclaims it on retry', async () => {
    const row = await upload(new Uint8Array(8)) // 全零字节，不符合 PNG 文件头
    const tenant = scoped(db, ws)
    const failing = {
      ...storage,
      delete: vi.fn().mockRejectedValue(new Error('private storage error')),
    }
    const input = { workspaceId: ws, fileId: row.id, userId }
    const error = { status: 422, code: 'UPLOAD_BLOCKED', details: { reason: 'unsure' } }
    await expect(completeUpload(db, failing, input, reviewConfig)).rejects.toMatchObject(error)
    expect(await tenant.findById(file, row.id)).toMatchObject({
      reviewStatus: 'blocked',
      status: 'pending',
    })
    await expect(completeUpload(db, storage, input)).rejects.toMatchObject(error)
    expect(await storage.head(row.r2Key)).toBeNull()
    await expect(tenant.findById(file, row.id)).rejects.toMatchObject({ status: 404 })
    expect(await tenant.count(contentModerationLog)).toBe(1)
  })

  it('keeps a legacy blocked portrait private without reporting it as a public figure', async () => {
    const tenant = scoped(db, ws)
    const row = await upload()
    await tenant.updateById(file, row.id, { reviewStatus: 'blocked', deletedAt: new Date() })
    await tenant.insert(contentModerationLog, {
      id: row.id,
      userId,
      stage: 'upload',
      reason: 'real_person',
    })
    await expect(
      completeUpload(db, storage, { workspaceId: ws, fileId: row.id, userId }),
    ).rejects.toMatchObject({ code: 'UPLOAD_BLOCKED', details: { reason: 'unsure' } })
    expect((await tenant.findById(contentModerationLog, row.id)).reason).toBe('real_person')
    expect(await storage.head(row.r2Key)).toBeNull()
  })

  it('serializes simultaneous confirmations so only one can consume the remaining quota', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    await fixture({ size: 5 * 1024 ** 3 - png.length - 1 })
    const rows = await Promise.all([upload(), upload()])
    const results = await Promise.allSettled(
      rows.map((row) =>
        completeUpload(db, storage, { workspaceId: ws, fileId: row.id }, mockReviewConfig),
      ),
    )
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toEqual([
      expect.objectContaining({ reason: expect.objectContaining({ code: 'UPGRADE_REQUIRED' }) }),
    ])
    expect(await getStorageUsage(db, ws)).toBe(5 * 1024 ** 3 - 1)
    const successful = results.find((result) => result.status === 'fulfilled')
    if (successful?.status !== 'fulfilled') throw new Error('Expected a confirmed upload')
    expect(
      await completeUpload(db, storage, { workspaceId: ws, fileId: successful.value.id }),
    ).toEqual(successful.value)
  })
})

describe('file access and sharing', () => {
  it.each(['upload', 'ai_output'] as const)(
    'keeps a blocked ready %s inaccessible on every file route',
    async (purpose) => {
      const row = await fixture({ purpose })
      const input = { workspaceId: ws, userId, fileId: row.id }
      const token = await createFileShare(db, input)
      const tenant = scoped(db, ws)
      // 即使历史分享 token 尚存，签名与重复确认也不能放行或删除被举报的已就绪文件。
      await tenant.updateById(file, row.id, { reviewStatus: 'blocked' })
      const signer = { ...storage, presignDownload: vi.fn() }
      const missing = { status: 404 }
      await expect(getFileDownload(db, signer, input)).rejects.toMatchObject(missing)
      await expect(getSharedFileDownload(db, signer, token)).rejects.toMatchObject(missing)
      await expect(completeUpload(db, signer, input)).rejects.toMatchObject(missing)
      await tenant.updateById(file, row.id, { publicToken: null })
      await expect(createFileShare(db, input)).rejects.toMatchObject(missing)
      expect(signer.presignDownload).not.toHaveBeenCalled()
      expect(await tenant.findById(file, row.id)).toMatchObject({
        status: 'ready',
        publicToken: null,
      })
      expect(await storage.head(row.r2Key)).not.toBeNull()
    },
  )

  it('serializes download signing and share creation with a concurrent takedown', async () => {
    const row = await fixture({})
    const input = { workspaceId: ws, userId, fileId: row.id }
    // 签名函数执行时，另一连接即使能看到同一行，也不能先提交下架。
    const signer = {
      ...storage,
      presignDownload: async () => {
        await expect(
          db.$client`select id from file where id=${row.id} for no key update nowait`,
        ).rejects.toMatchObject({ code: '55P03' })
        return 'signed'
      },
    }
    await expect(getFileDownload(db, signer, input)).resolves.toBe('signed')

    // 确认分享更新已发出且正等待文件锁，再提交下架；Postgres 必须按新状态重验写入条件。
    let markUpdating!: () => void
    const updating = new Promise<void>((resolve) => {
      markUpdating = resolve
    })
    const sharingDb = createDb(env.HYPERDRIVE, {
      debug: (_connection, query) => {
        if (query.startsWith('update "file"')) markUpdating()
      },
    })
    try {
      let share: Promise<unknown> | undefined
      await db.transaction(async (tx) => {
        await scoped(tx, ws).updateById(file, row.id, {
          reviewStatus: 'blocked',
          publicToken: null,
        })
        share = createFileShare(sharingDb, input).catch((error: unknown) => error)
        await Promise.race([updating, share])
      })
      expect(await share).toMatchObject({ status: 404 })
      expect((await scoped(db, ws).findById(file, row.id)).publicToken).toBeNull()
    } finally {
      await sharingDb.$client.end()
    }
  })

  it('streams an object range with its returned length and HTTP ETag', async () => {
    const row = await fixture({})
    const partial = await storage.read?.(row.r2Key, { offset: 2, length: 3 })
    if (!partial) throw new Error('Expected a readable object range')
    expect(partial).toMatchObject({
      size: 3,
      etag: (await storageEnv.FILES.head(row.r2Key))?.httpEtag,
    })
    expect(await new Response(partial.body).text()).toBe('xtu')
  })

  it('hides pending and cross-workspace files, permits ready downloads, and revokes a public token immediately', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    const row = await upload()
    await expect(
      getFileDownload(db, storage, { workspaceId: ws, fileId: row.id }),
    ).rejects.toMatchObject({ status: 404 })
    await completeUpload(db, storage, { workspaceId: ws, fileId: row.id }, mockReviewConfig)
    await expect(
      getFileDownload(db, storage, { workspaceId: otherWs, fileId: row.id }),
    ).rejects.toMatchObject({ status: 404 })
    expect(
      new URL(
        await getFileDownload(db, storage, { workspaceId: ws, fileId: row.id }),
      ).searchParams.get('X-Amz-Expires'),
    ).toBe('300')
    await expect(
      createFileShare(db, { workspaceId: ws, userId: newId(), fileId: row.id }),
    ).rejects.toMatchObject({ status: 404 })
    const token = await createFileShare(db, { workspaceId: ws, userId, fileId: row.id })
    expect(await getSharedFileDownload(db, storage, token)).toContain(row.id)
    await revokeFileShare(db, { workspaceId: ws, userId, fileId: row.id })
    await expect(getSharedFileDownload(db, storage, token)).rejects.toMatchObject({ status: 404 })
    expect(await createFileShare(db, { workspaceId: ws, userId, fileId: row.id })).not.toBe(token)
  })
})

describe('file cleanup', () => {
  it('removes abandoned uploads and retained deleted-workspace files, preserving fresh pending and active ready files', async () => {
    const now = new Date()
    const old = await fixture({ status: 'pending', createdAt: new Date(now.getTime() - 3_600_001) })
    const fresh = await fixture({ status: 'pending' })
    const ready = await fixture({})
    await db
      .update(organization)
      .set({ deletedAt: new Date(now.getTime() - 31 * 86_400_000) })
      .where(eq(organization.id, otherWs))
    const expired = await fixture({ workspaceId: otherWs })
    // 并行测试文件共用一个库：只处理本用例的两个空间
    expect(
      await cleanupFiles(db, storageEnv.FILES, { now, workspaceIds: [ws, otherWs] }),
    ).toMatchObject({
      deleted: 2,
      failed: 0,
    })
    for (const row of [old, expired]) {
      expect(await storageEnv.FILES.head(row.r2Key)).toBeNull()
      expect(await db.select().from(file).where(eq(file.id, row.id))).toHaveLength(0)
    }
    for (const row of [fresh, ready]) expect(await storageEnv.FILES.head(row.r2Key)).not.toBeNull()
  })

  it('deletes expired image uploads from storage and the database, preserving recent images, videos and generated results', async () => {
    const old = new Date(Date.now() - 25 * 3_600_000)
    const expired = await fixture({ createdAt: old })
    const recent = await fixture({ createdAt: new Date(Date.now() - 23 * 3_600_000) })
    const output = await fixture({ purpose: 'ai_output', createdAt: old })
    const video = await fixture({ mime: 'video/mp4', createdAt: old })
    expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
      deleted: 1,
      failed: 0,
    })
    expect(await storageEnv.FILES.head(expired.r2Key)).toBeNull()
    await expect(scoped(db, ws).findById(file, expired.id)).rejects.toMatchObject({ status: 404 })
    for (const kept of [recent, output, video]) {
      expect(await storageEnv.FILES.head(kept.r2Key)).not.toBeNull()
      expect((await scoped(db, ws).findById(file, kept.id)).r2Key).toBe(kept.r2Key)
    }
  })

  it.each(['queued', 'running'] as const)(
    'retains primary and fallback inputs of a %s task until it finishes',
    async (status) => {
      const createdAt = new Date(Date.now() - 25 * 3_600_000)
      const primary = await fixture({ createdAt })
      const fallback = await fixture({ createdAt })
      const unrelated = await fixture({ createdAt })
      const id = newId()
      const tenant = scoped(db, ws)
      await tenant.insert(aiTask, {
        id,
        userId,
        kind: 'video',
        modelKey: 'test',
        provider: 'fixture',
        providerRequestKey: id,
        status,
        pricing: { mode: 'per_call', credits: 1 },
        deadlineAt: new Date(Date.now() + 3_600_000),
        input: {
          params: { image_input: primary.id, prompt: unrelated.id },
          fileParams: ['image_input'],
          failover: { candidates: [{ params: { source: fallback.id }, fileParams: ['source'] }] },
        },
      })
      expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
        deleted: 1,
        failed: 0,
      })
      expect(await storageEnv.FILES.head(unrelated.r2Key)).toBeNull()
      for (const kept of [primary, fallback]) {
        expect(await storageEnv.FILES.head(kept.r2Key)).not.toBeNull()
        expect((await tenant.findById(file, kept.id)).r2Key).toBe(kept.r2Key)
      }
      await tenant.updateById(aiTask, id, { status: 'succeeded' })
      expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
        deleted: 2,
        failed: 0,
      })
      for (const row of [primary, fallback]) {
        expect(await storageEnv.FILES.head(row.r2Key)).toBeNull()
        await expect(tenant.findById(file, row.id)).rejects.toMatchObject({ status: 404 })
      }
    },
  )

  it('removes replayed blocked objects only after expiry and retries failed deletions without removing audit history', async () => {
    const tenant = scoped(db, ws)
    const id = newId()
    const key = `ws/${ws}/${id}`
    objectKeys.push(key)
    await storageEnv.FILES.put(key, 'replayed')
    await tenant.insert(contentModerationLog, {
      id,
      userId,
      stage: 'upload',
      reason: 'unsure',
      replayCleanupAt: new Date(Date.now() + 3_600_000),
    })
    expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
      deleted: 0,
    })
    expect(await storageEnv.FILES.head(key)).not.toBeNull()
    await tenant.updateById(contentModerationLog, id, {
      replayCleanupAt: new Date(Date.now() - 1_000),
    })
    const broken = { delete: vi.fn().mockRejectedValue(new Error('unavailable')) }
    expect(await cleanupFiles(db, broken, { workspaceIds: [ws] })).toMatchObject({
      failed: 1,
      deleted: 0,
    })
    expect((await tenant.findById(contentModerationLog, id)).replayCleanupAt).not.toBeNull()
    expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
      failed: 0,
      deleted: 1,
    })
    expect(await storageEnv.FILES.head(key)).toBeNull()
    expect(await tenant.findById(contentModerationLog, id)).toMatchObject({
      reason: 'unsure',
      replayCleanupAt: null,
    })
    expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
      deleted: 0,
    })
  })

  it('cleans up the exact object key of a blocked upload with a mock generation marker', async () => {
    const tenant = scoped(db, ws)
    const { fileId } = await declareUpload(
      db,
      storage,
      {
        ...consent,
        workspaceId: ws,
        userId,
        mime: 'image/png',
        size: png.length,
        filename: 'mock-fail.png',
      },
      { mediaMockEnabled: true },
    )
    const { r2Key } = await tenant.findById(file, fileId)
    expect(r2Key).toBe(`ws/${ws}/${fileId}/mock-fail`)
    objectKeys.push(r2Key)
    await storageEnv.FILES.put(r2Key, png, { httpMetadata: { contentType: 'image/png' } })
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    await expect(
      completeUpload(
        db,
        storage,
        { workspaceId: ws, userId, fileId, filename: 'mock-block-public-figure.png' },
        mockReviewConfig,
      ),
    ).rejects.toMatchObject({ code: 'UPLOAD_BLOCKED' })
    expect(await tenant.findById(contentModerationLog, fileId)).toMatchObject({
      replayObjectKey: r2Key,
    })
    await storageEnv.FILES.put(r2Key, png)
    await tenant.updateById(contentModerationLog, fileId, {
      replayCleanupAt: new Date(Date.now() - 1000),
    })
    expect(await cleanupFiles(db, storage, { workspaceIds: [ws] })).toMatchObject({
      deleted: 1,
      failed: 0,
    })
    expect(await storage.head(r2Key)).toBeNull()
    expect(await tenant.findById(contentModerationLog, fileId)).toMatchObject({
      replayObjectKey: null,
      replayCleanupAt: null,
    })
  })

  it('keeps the database retry anchor when R2 deletion fails and succeeds on the next run', async () => {
    const row = await fixture({ status: 'pending', createdAt: new Date(Date.now() - 3_600_001) })
    const fail = { delete: vi.fn().mockRejectedValue(new Error('object delete failed')) }
    expect(await cleanupFiles(db, fail, { workspaceIds: [ws] })).toMatchObject({
      deleted: 0,
      failed: 1,
    })
    expect(await scoped(db, ws).findById(file, row.id)).toBeDefined()
    expect(await storageEnv.FILES.head(row.r2Key)).not.toBeNull()
    expect(await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [ws] })).toMatchObject({
      deleted: 1,
      failed: 0,
    })
    expect(await storageEnv.FILES.head(row.r2Key)).toBeNull()
  })
})

describe('file cleanup safeguards (add-ops-safeguards 1.2)', () => {
  const extra: string[] = []
  async function deletedWorkspace(deletedAt: Date) {
    const id = newId()
    extra.push(id)
    await db.insert(organization).values({ id, name: 'Expired', slug: id, deletedAt })
    return id
  }
  const exists = async (row: { id: string }) =>
    (await db.select({ id: file.id }).from(file).where(eq(file.id, row.id))).length > 0
  afterEach(async () => {
    await db.delete(file).where(inArray(file.workspaceId, extra))
    await db.delete(organization).where(inArray(organization.id, extra))
    extra.length = 0
  })

  it('caps workspaces and objects per round, oldest due first, leaving the rest for later rounds', async () => {
    const oldest = await deletedWorkspace(new Date('2024-02-01T00:00:00Z'))
    const middle = await deletedWorkspace(new Date('2024-03-01T00:00:00Z'))
    const newest = await deletedWorkspace(new Date('2024-04-01T00:00:00Z'))
    const files = {
      oldest: [await fixture({ workspaceId: oldest }), await fixture({ workspaceId: oldest })],
      middle: [await fixture({ workspaceId: middle })],
      newest: [await fixture({ workspaceId: newest })],
    }
    const warn = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      // 每轮 2 个空间：最早到期的两个空间先处理（范围内排序，不依赖库中有没有更早的遗留数据）
      const workspaceIds = [oldest, middle, newest]
      const first = await cleanupFiles(db, storageEnv.FILES, { workspaceCap: 2, workspaceIds })
      expect(first.guard).toMatchObject({ capReached: true, tripped: [] })
      for (const row of [...files.oldest, ...files.middle]) expect(await exists(row)).toBe(false)
      for (const row of files.newest) expect(await exists(row)).toBe(true)
      await cleanupFiles(db, storageEnv.FILES, { workspaceCap: 2, workspaceIds })
      for (const row of files.newest) expect(await exists(row)).toBe(false)
      // 对象上限：一个空间 3 个文件、每轮 2 个对象
      const big = await deletedWorkspace(new Date('2024-02-15T00:00:00Z'))
      const rows = [
        await fixture({ workspaceId: big, createdAt: new Date('2025-01-01T00:00:00Z') }),
        await fixture({ workspaceId: big, createdAt: new Date('2025-01-02T00:00:00Z') }),
        await fixture({ workspaceId: big, createdAt: new Date('2025-01-03T00:00:00Z') }),
      ]
      const capped = await cleanupFiles(db, storageEnv.FILES, { objectCap: 2, workspaceIds: [big] })
      expect(capped).toMatchObject({ deleted: 2, guard: { processed: 2, capReached: true } })
      expect(await Promise.all(rows.map(exists))).toEqual([false, false, true])
      await cleanupFiles(db, storageEnv.FILES, { objectCap: 2, workspaceIds: [big] })
      expect(await exists(rows[2] as { id: string })).toBe(false)
    } finally {
      warn.mockRestore()
    }
  })

  it('never deletes files of a workspace whose deletion time is before the floor and reports the rows', async () => {
    const corrupted = await deletedWorkspace(new Date(0))
    const normal = await deletedWorkspace(new Date('2024-05-01T00:00:00Z'))
    const kept = await fixture({ workspaceId: corrupted })
    const removed = await fixture({ workspaceId: normal })
    const corruptImage = await fixture({ workspaceId: normal, createdAt: new Date(0) })
    const result = await cleanupFiles(db, storageEnv.FILES, { workspaceIds: [corrupted, normal] })
    // 区间外探测按设计统计全库：并行用例或遗留数据也可能带来删除时间早于下限的空间，只要求至少有本用例这 1 个
    const outOfRange = result.guard.tripped.find(({ reason }) => reason === 'rows-out-of-range')
    expect(outOfRange?.count).toBeGreaterThanOrEqual(1)
    expect(await exists(kept)).toBe(true)
    expect(await storageEnv.FILES.head(kept.r2Key)).not.toBeNull()
    expect(await exists(removed)).toBe(false)
    expect(await exists(corruptImage)).toBe(true)
    expect(await storageEnv.FILES.head(corruptImage.r2Key)).not.toBeNull()
  })

  /** 记录每条发出 SQL 的客户端（postgres.js 的 debug 回调），只取候选空间查询 */
  function recordingDb() {
    const queries: { query: string; params: unknown[] }[] = []
    const recording = createDb(env.HYPERDRIVE, {
      debug: (_connection, query, params) => queries.push({ query, params }),
    })
    const candidates = () => {
      const found = queries.filter((q) => q.query.startsWith('select workspace_id from ('))
      queries.length = 0
      expect(found).toHaveLength(1)
      return found[0] as { query: string; params: unknown[] }
    }
    return { db: recording, candidates }
  }
  // 生产查询的基线。测试范围只增加外层空间条件，不改变时间与引用保护。
  const UNSCOPED_CANDIDATES = `select workspace_id from (
    select file.id, file.workspace_id, file.r2_key, file.created_at, false as replay,
      least(
        case when o.deleted_at>=$1 and o.deleted_at<=$2
          then o.deleted_at+$3*interval '1 millisecond' end,
        case when file.status='pending' and file.created_at>=$4 and file.created_at<$5
          then file.created_at+$6*interval '1 millisecond' end,
        case when file.purpose='upload' and file.status='ready' and file.mime like 'image/%' and file.created_at>=$7 and file.created_at<$8
          then file.created_at+$9*interval '1 millisecond' end,
        case when file.purpose='ai_output' and file.status='ready' and file.deleted_at>=$10 and file.deleted_at<=$11
          then file.deleted_at end
      ) as due_at
    from file join organization o on o.id=file.workspace_id
    where true
      and not exists(select 1 from studio_work w where w.file_id=file.id)
      and not ((file.purpose='upload' and file.status='ready' and file.mime like 'image/%') and (file.created_at<$12 or file.created_at>$13 or exists (
    select 1 from ai_task t
    cross join lateral jsonb_array_elements(jsonb_build_array(t.input)
      || coalesce(t.input #> '{failover,candidates}', '[]'::jsonb)) attempt
    cross join lateral jsonb_array_elements_text(attempt->'fileParams') field_name
    where t.workspace_id=file.workspace_id and t.status in ('queued','running')
      and lower(attempt->'params'->>field_name)=file.id::text)))
    union all
    select id, workspace_id, coalesce(replay_object_key, 'ws/' || workspace_id || '/' || id),
      created_at, true, replay_cleanup_at
    from content_moderation_log
    where true and stage='upload' and reason<>'approved'
      and replay_cleanup_at>=$14 and replay_cleanup_at<=$15) candidates
      where due_at is not null
      group by workspace_id order by min(due_at), workspace_id limit $16`

  it('without workspaceIds the candidate query text and parameters are unchanged and nothing is deleted', async () => {
    const { db: recording, candidates } = recordingDb()
    try {
      const bucket = { delete: vi.fn() }
      // 对象上限 0：只执行探测与候选查询，循环开始即退出，不会动到并行用例的数据
      // cleanup-scope: unscoped-ok 对象上限为 0，不读取也不删除任何文件
      expect(await cleanupFiles(recording, bucket, { objectCap: 0 })).toMatchObject({
        deleted: 0,
        failed: 0,
      })
      const unscoped = candidates()
      expect(unscoped.query).toBe(UNSCOPED_CANDIDATES)
      const floor = BULK_JOB_TIME_FLOOR.toISOString()
      const [, retained, , , pending, , , inputBefore, , , now] = unscoped.params
      expect(unscoped.params.map(String)).toEqual([
        floor,
        retained,
        String(30 * 86_400_000),
        floor,
        pending,
        String(3_600_000),
        floor,
        inputBefore,
        String(86_400_000),
        floor,
        now,
        floor,
        now,
        floor,
        now,
        String(FILES_CLEANUP_WORKSPACE_CAP),
      ])
      expect(bucket.delete).not.toHaveBeenCalled()
    } finally {
      await recording.$client.end()
    }
  })

  it('workspaceIds only narrows candidates: storage deletes stay inside the scope', async () => {
    const { db: recording, candidates } = recordingDb()
    try {
      // 范围外的空间到期更早，不限范围时会排在第一位
      const outside = await deletedWorkspace(new Date('2024-01-01T00:00:00Z'))
      const inside = await deletedWorkspace(new Date('2024-02-01T00:00:00Z'))
      const outsideRow = await fixture({ workspaceId: outside })
      const insideRow = await fixture({ workspaceId: inside })
      const bucket = { delete: vi.fn((key: string) => storageEnv.FILES.delete(key)) }
      expect(await cleanupFiles(recording, bucket, { workspaceIds: [inside] })).toMatchObject({
        deleted: 1,
        failed: 0,
      })
      // 收窄后只多一个空间条件，其余文本不变、后续参数顺延一位
      const scoped = candidates()
      expect(scoped.query).toBe(
        UNSCOPED_CANDIDATES.replace('limit $16', 'limit $17').replace(
          'where due_at is not null\n      group by',
          'where due_at is not null and workspace_id in ($16)\n      group by',
        ),
      )
      expect(scoped.params[15]).toBe(inside)
      expect(scoped.params).toHaveLength(17)
      // 对象删除只针对候选集：范围外的记录与对象都还在
      expect(bucket.delete.mock.calls).toEqual([[insideRow.r2Key]])
      expect(await exists(insideRow)).toBe(false)
      expect(await exists(outsideRow)).toBe(true)
      expect(await storageEnv.FILES.head(outsideRow.r2Key)).not.toBeNull()
      // 空范围不选任何空间
      expect(await cleanupFiles(recording, bucket, { workspaceIds: [] })).toMatchObject({
        deleted: 0,
        failed: 0,
      })
      expect(candidates().query).toContain('where due_at is not null and false\n      group by')
      expect(bucket.delete).toHaveBeenCalledTimes(1)
      expect(await exists(outsideRow)).toBe(true)
    } finally {
      await recording.$client.end()
    }
  })

  it.each([
    ['workspace retention replaced by 0', { workspaceRetentionDays: 0 }, 'retention-too-short'],
    ['input retention below 24 hours', { inputRetentionMs: 23 * 3_600_000 }, 'retention-too-short'],
    ['pending retention replaced by 0', { pendingRetentionMs: 0 }, 'retention-too-short'],
    ['seconds mistaken for milliseconds', { workspaceRetentionDays: 1e7 }, 'cutoff-before-floor'],
    ['app clock 10 minutes ahead', { now: new Date(Date.now() + 600_000) }, 'clock-skew'],
  ] as const)('skips the whole round when %s', async (_, options, reason) => {
    const expired = await deletedWorkspace(new Date('2024-05-01T00:00:00Z'))
    const rows = [
      await fixture({ workspaceId: expired }),
      await fixture({ status: 'pending', createdAt: new Date(Date.now() - 2 * 3_600_000) }),
    ]
    const bucket = { delete: vi.fn() }
    expect(await cleanupFiles(db, bucket, { ...options, workspaceIds: [expired, ws] })).toEqual({
      deleted: 0,
      failed: 0,
      guard: { processed: 0, capReached: false, tripped: [{ reason }] },
    })
    expect(bucket.delete).not.toHaveBeenCalled()
    for (const row of rows) expect(await exists(row)).toBe(true)
  })
})
