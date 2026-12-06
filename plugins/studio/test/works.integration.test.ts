import { aiTask, file, scoped, studioWork } from '@memewhirl/db'
import { getFileDownload } from '@memewhirl/storage'
import { eq, sql } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { STUDIO_KINDS } from '../src/kinds.ts'
import {
  getPublicWorkBySlug,
  getPublicWorkMedia,
  listPublicSitemapWorks,
  listPublicWorks,
  listRelatedPublicWorks,
} from '../src/web/public-works.ts'
import { publishStudioWork } from '../src/web/publish.ts'
import { listStudioWorks } from '../src/web/works.ts'
import { deleteStudioWork } from '../src/web/works-delete.server.ts'
import {
  deleteStudioFixtures,
  seedStudioOutput,
  seedStudioWorkspace,
  testDb,
} from './works-fixtures.ts'

const db = testDb()
const workspaceIds: string[] = []
afterAll(async () => {
  try {
    await deleteStudioFixtures(db, workspaceIds)
  } finally {
    await db.close()
  }
})
async function workspace() {
  const result = await seedStudioWorkspace(db)
  workspaceIds.push(result.workspaceId)
  return result
}

describe('Studio 我的作品', () => {
  it('只展示本空间未删除且已成功生成的输出，区分公开审核和私有', async () => {
    const local = await workspace()
    const elsewhere = await workspace()
    const image = await seedStudioOutput(db, local)
    const video = await seedStudioOutput(db, local, { kind: 'video' })
    const unpublished = await seedStudioOutput(db, local)
    const deleted = await seedStudioOutput(db, local)
    const orphaned = await seedStudioOutput(db, local)
    const foreign = await seedStudioOutput(db, elsewhere)
    await seedStudioOutput(db, local, { status: 'failed' })
    const tenant = scoped(db, local.workspaceId)
    await tenant.updateById(file, deleted.fileId, { deletedAt: new Date() })
    await tenant.updateById(file, orphaned.fileId, { sourceTaskId: foreign.taskId })
    const filter = { workspaceId: local.workspaceId, kinds: STUDIO_KINDS }
    const actor = { userId: local.userId, role: 'owner', workspaceReadOnly: false }
    const work = await publishStudioWork(db, {
      ...filter,
      actor,
      fileId: image.fileId,
      title: 'A view',
      showPrompt: false,
    })
    await tenant.updateById(studioWork, work.id, {
      moderation: 'removed',
      removalReason: '侵权',
    })

    const results = await listStudioWorks(db, { ...filter, visibility: 'public' })
    expect(results.works).toMatchObject([
      { fileId: image.fileId, work: { id: work.id, moderation: 'removed', removalReason: '侵权' } },
    ])
    expect(
      (await listStudioWorks(db, { ...filter, visibility: 'private' })).works.map(
        ({ fileId }) => fileId,
      ),
    ).toEqual([unpublished.fileId, video.fileId])
    expect((await listStudioWorks(db, { ...filter, kind: 'video' })).works).toMatchObject([
      { fileId: video.fileId, kind: 'video', work: null },
    ])
    await expect(
      listStudioWorks(db, { ...filter, kind: 'video', kinds: ['image'] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('举报下架的文件从私有作品、公开详情、媒体和站点地图消失，原作者也无法重新发布', async () => {
    const local = await workspace()
    const output = await seedStudioOutput(db, local)
    const site = local.workspaceId
    const scope = { site, kinds: STUDIO_KINDS }
    const input = {
      ...scope,
      ...local,
      actor: { userId: local.userId, role: 'owner', workspaceReadOnly: false },
      fileId: output.fileId,
      title: 'Published work',
      showPrompt: false,
    }
    const work = await publishStudioWork(db, input)
    const tenant = scoped(db, local.workspaceId)
    await tenant.updateById(studioWork, work.id, { moderation: 'approved' })
    await tenant.updateById(file, output.fileId, { reviewStatus: 'blocked' })
    expect((await listStudioWorks(db, input)).works).toEqual([])
    expect(await getPublicWorkBySlug(db, { ...scope, slug: work.slug })).toBeNull()
    expect(
      await getPublicWorkMedia(db, { ...scope, workId: work.id, version: work.version }),
    ).toBeNull()
    expect((await listPublicSitemapWorks(db, { ...scope, page: 1 })).works).toEqual([])
    await expect(publishStudioWork(db, input)).rejects.toMatchObject({ status: 404 })
  })

  it('梗作品只返回结果文件，历史发布快照不会出现在公开列表、详情和做同款', async () => {
    const local = await workspace()
    const tenant = scoped(db, local.workspaceId)
    const ordinary = await seedStudioOutput(db, local)
    const meme = await seedStudioOutput(db, local, {
      kind: 'video',
      input: { params: { prompt: 'private-prompt' } },
    })
    const site = local.workspaceId
    const scope = { site, kinds: STUDIO_KINDS }
    const input = { ...scope, workspaceId: local.workspaceId }
    const publish = {
      ...input,
      fileId: meme.fileId,
      title: 'private-title',
      showPrompt: true,
      actor: { userId: local.userId, role: 'owner', workspaceReadOnly: false },
    }
    // 模拟旧快照已包含可公开的提示词、模型键和用标题生成的地址。
    const snapshot = await publishStudioWork(db, publish)
    await tenant.updateById(aiTask, meme.taskId, { memeId: 'dance' })
    const page = await listStudioWorks(db, { ...input, visibility: 'private' })
    expect(page.works).toEqual([
      {
        fileId: meme.fileId,
        memeId: 'dance',
        status: 'succeeded',
        kind: 'video',
        mime: 'video/mp4',
        width: 640,
        height: 480,
        duration: 2.125,
        work: null,
      },
      expect.objectContaining({
        fileId: ordinary.fileId,
        prompt: '原始旧提示词',
        modelKey: 'studio-fixture-image',
      }),
    ])
    await expect(publishStudioWork(db, publish)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await listPublicWorks(db, { ...scope, pageSize: 10 })).works).toEqual([])
    expect(
      await listRelatedPublicWorks(db, { ...scope, workId: ordinary.taskId, kind: 'video' }),
    ).toEqual([])
    expect(await getPublicWorkBySlug(db, { ...scope, slug: snapshot.slug })).toBeNull()
    const storage = {
      head: vi.fn(),
      presignUpload: vi.fn(),
      delete: vi.fn(),
      presignDownload: vi.fn(async () => 'https://storage.test/video'),
    }
    await expect(getFileDownload(db, storage, { ...publish, download: true })).resolves.toBe(
      'https://storage.test/video',
    )
    expect(storage.presignDownload).toHaveBeenCalledWith(meme.r2Key, true)
    await deleteStudioWork(db, storage, publish, { invalidate: vi.fn() })
    expect(storage.delete).toHaveBeenCalledWith(meme.r2Key)
    await expect(getFileDownload(db, storage, publish)).rejects.toMatchObject({ status: 404 })
  })

  it('按生成时间倒序且游标跨微秒与同一时间戳时不漏行', async () => {
    const local = await workspace()
    const createdAt = new Date('2026-11-25T08:00:00Z')
    const first = await seedStudioOutput(db, local, { fileCreatedAt: createdAt })
    const tie = await seedStudioOutput(db, local, { fileCreatedAt: createdAt })
    const microsecond = await seedStudioOutput(db, local, { fileCreatedAt: createdAt })
    await scoped(db, local.workspaceId).update(
      file,
      {
        createdAt: sql`${file.createdAt} + interval '1 microsecond'`,
      },
      eq(file.id, microsecond.fileId),
    )

    const input = { workspaceId: local.workspaceId, kinds: STUDIO_KINDS, limit: 1 }
    const page1 = await listStudioWorks(db, input)
    const page2 = await listStudioWorks(db, { ...input, cursor: page1.nextCursor ?? '' })
    const page3 = await listStudioWorks(db, { ...input, cursor: page2.nextCursor ?? '' })
    expect([page1.works[0]?.fileId, page2.works[0]?.fileId, page3.works[0]?.fileId]).toEqual([
      microsecond.fileId,
      tie.fileId,
      first.fileId,
    ])
    expect(page3.nextCursor).toBeNull()
  })
})
