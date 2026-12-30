import { ensurePersonalWorkspace } from '@memewhirl/auth'
import { getCreditBalance, grant, hold, release } from '@memewhirl/credits'
import { aiModel, aiTask, file, scoped, user, userConsent } from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { newId } from '@memewhirl/shared'
import { memeNetworkHash } from '@memewhirl/shared/meme-network'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { submitMemeMedia } from '../../../plugins/media/src/web/meme.server.ts'
import {
  memeConsentInput,
  readMemeConsent,
  readMemeTask,
  submitMemeGeneration,
  submitMemeInput,
} from '../src/features/memes/generate.server.ts'
import { MEME_SELF_PHOTO_VERSION, MEME_TERMS_VERSION } from '../src/features/memes/terms.ts'
import { templateConfig } from '../src/server/template-config.ts'

import { createAdminTestDb } from './admin-test-resources.ts'

const db = createAdminTestDb()
const sql = db.$client
const me = newId()
const other = newId()
const image = newId()
const fixturePrompt = 'fixture dance prompt'
const networkSecret = 'fixture-only-' + me
const runtimeConfig: { BETTER_AUTH_SECRET: string; MEME_PROMPTS?: string | undefined } = {
  BETTER_AUTH_SECRET: networkSecret,
  MEME_PROMPTS: JSON.stringify({ dance: fixturePrompt, 'fashion-show': fixturePrompt }),
}
const start = vi.fn(async () => ({}))

vi.mock('../src/server/runtime.ts', () => ({
  getWebRuntime: () => ({
    requestMeta: { clientIp: '198.51.100.11' },
    config: runtimeConfig,
  }),
}))
vi.mock('../../../plugins/media/src/web/runtime.ts', () => ({
  getFileMediaHttpDeps: () => ({
    db,
    env: { APP_URL: 'http://localhost:3000', MEDIA_WEBHOOK_SECRET: 'fixture-only' },
    workflow: { available: true, value: { create: start } },
    providerFactory: () => {
      throw Error('Tests must not contact providers')
    },
    entitlements: async () => ({
      key: 'free',
      sort: 0,
      features: { ...DEFAULT_FREE_FEATURES, models: ['*'], maxConcurrentTasks: 2 },
    }),
  }),
}))

describe.skipIf(!templateConfig.plugins.media)('梗生成与个人空间查询', () => {
  const confirmation = {
    fileId: image,
    version: MEME_TERMS_VERSION,
    rightsConfirmed: true,
  } as const
  const input = { memeId: 'dance', fileId: image, rightsConfirmed: true }
  // 夹具使用同一套服务器梗配置与媒体提交逻辑，工作流的外部执行器替换为本地记录器。
  beforeAll(async () => {
    await db
      .insert(user)
      .values(
        [me, other].map((id) => ({ id, name: 'Meme test', email: `${id}@meme-test.invalid` })),
      )
    await ensurePersonalWorkspace(db, { id: me })
    await ensurePersonalWorkspace(db, { id: other })
    await scoped(db, me).insert(file, {
      id: image,
      userId: me,
      purpose: 'upload',
      status: 'pending',
      mime: 'image/png',
      size: 10,
      r2Key: `ws/${me}/${image}`,
    })
    await grant(db, { workspaceId: me, source: 'admin', sourceRef: newId(), amount: 20 })
    await db.insert(aiModel).values({
      key: 'meme-dance',
      kind: 'video',
      provider: 'fal',
      providerModelId: 'fixture/dance',
      pricing: { mode: 'per_call', credits: 8 },
      paramsSchema: {
        type: 'object',
        required: ['prompt', 'reference_image'],
        properties: {
          prompt: { type: 'string' },
          reference_image: { type: 'string', format: 'file', 'x-standard': { param: 'image' } },
        },
      },
    })
  })
  afterAll(async () => {
    const networkHash = await memeNetworkHash('198.51.100.11', networkSecret)
    // 只回收本夹具实际使用的网络次数和对应的全站次数。
    await sql`with counters as (delete from free_generation_usage where scope_key=${'net:' + networkHash} returning day,count)
      update free_generation_usage g set count=g.count-c.count from counters c where g.day=c.day and g.scope_key='site'`
    await sql`delete from file where workspace_id in (${me},${other})`
    await sql`delete from ai_task where workspace_id=${me}`
    await sql`delete from credit_hold_allocation where hold_id in (select id from credit_hold where workspace_id=${me})`
    await sql`delete from credit_ledger where workspace_id=${me}`
    await sql`delete from credit_hold where workspace_id=${me}`
    await sql`delete from credit_grant where workspace_id=${me}`
    await sql`delete from user_consent where user_id in (${me},${other})`
    await sql`delete from member where organization_id in (${me},${other})`
    await sql`delete from organization where id in (${me},${other})`
    await sql`delete from "user" where id in (${me},${other})`
    await sql`delete from ai_model where key='meme-dance' and provider_model_id='fixture/dance'`
    await sql.end()
  })
  it('拒绝客户端夹带模型、隐藏提示词或空间选择', () => {
    for (const key of ['modelKey', 'prompt', 'params', 'workspaceId']) {
      expect(submitMemeInput.safeParse({ ...input, [key]: 'extra' }).success).toBe(false)
    }
  })
  it('上传确认必须明确选择同意并指定照片', () => {
    for (const invalid of [
      { version: MEME_TERMS_VERSION },
      { ...confirmation, rightsConfirmed: false },
      { ...confirmation, rightsConfirmed: undefined },
    ])
      expect(memeConsentInput.safeParse(invalid).success).toBe(false)
  })
  it('账号条款、别人的确认或另一张图片的授权不能代替当前照片的确认', async () => {
    await db.insert(userConsent).values([
      { userId: me, version: 'v1' },
      { userId: me, version: MEME_TERMS_VERSION, fileId: newId() },
      { userId: other, version: MEME_TERMS_VERSION, fileId: image },
    ])
    await expect(readMemeConsent(db, other, confirmation)).rejects.toMatchObject({ status: 404 })
    await expect(submitMemeGeneration(db, me, input, submitMemeMedia)).rejects.toMatchObject({
      code: 'TERMS_NOT_ACCEPTED',
    })
    expect(start).not.toHaveBeenCalled()
  })
  it('旧审核通过的照片不能事后补签，生成前必须重新上传审核', async () => {
    const legacyId = newId()
    await scoped(db, me).insert(file, {
      id: legacyId,
      userId: me,
      purpose: 'upload',
      status: 'ready',
      reviewStatus: 'approved',
      mime: 'image/png',
      size: 10,
      r2Key: `ws/${me}/${legacyId}`,
    })
    await expect(
      readMemeConsent(db, me, { ...confirmation, fileId: legacyId }),
    ).rejects.toMatchObject({ code: 'UPLOAD_NOT_REVIEWED' })
    await expect(
      submitMemeGeneration(db, me, { ...input, fileId: legacyId }, submitMemeMedia),
    ).rejects.toMatchObject({ code: 'TERMS_NOT_ACCEPTED' })
    expect(start).not.toHaveBeenCalled()
  })
  it('缺少密钥时返回 503，既不创建任务也不预扣积分', async () => {
    const saved = runtimeConfig.MEME_PROMPTS
    runtimeConfig.MEME_PROMPTS = undefined
    try {
      await expect(submitMemeGeneration(db, me, input, submitMemeMedia)).rejects.toMatchObject({
        code: 'MEME_UNAVAILABLE',
        status: 503,
        message:
          "This meme isn't available right now. No credits were used. Try another meme or try again later.",
      })
      expect(await scoped(db, me).count(aiTask)).toBe(0)
      expect(await getCreditBalance(db, me)).toMatchObject({ available: 20, held: 0 })
      expect(start).not.toHaveBeenCalled()
    } finally {
      runtimeConfig.MEME_PROMPTS = saved
    }
  })
  it('未确认权利、条款过期或图片未通过审核均不预扣积分', async () => {
    await expect(
      submitMemeGeneration(db, me, { ...input, rightsConfirmed: false }, submitMemeMedia),
    ).rejects.toMatchObject({ code: 'RIGHTS_NOT_CONFIRMED', status: 400 })
    await expect(
      submitMemeGeneration(db, me, { ...input, memeId: 'constructor' }, submitMemeMedia),
    ).rejects.toMatchObject({ code: 'MEME_UNKNOWN', status: 404 })
    await expect(
      readMemeConsent(db, me, { ...confirmation, version: 'old-version' }),
    ).rejects.toMatchObject({
      code: 'TERMS_NOT_ACCEPTED',
      status: 409,
    })
    await expect(submitMemeGeneration(db, me, input, submitMemeMedia)).rejects.toMatchObject({
      code: 'TERMS_NOT_ACCEPTED',
    })
    await expect(readMemeConsent(db, me, confirmation)).rejects.toMatchObject({ status: 404 })
    await db.insert(userConsent).values({ userId: me, fileId: image, version: MEME_TERMS_VERSION })
    await expect(submitMemeGeneration(db, me, input, submitMemeMedia)).rejects.toMatchObject({
      code: 'UPLOAD_NOT_REVIEWED',
      status: 409,
    })
    expect(await getCreditBalance(db, me)).toMatchObject({ available: 20, held: 0 })
    expect(await scoped(db, me).count(aiTask)).toBe(0)
    expect(start).not.toHaveBeenCalled()
  })
  it('真实生成关闭时，即使照片已审、已确认、积分足够，也在任何副作用之前拒收', async () => {
    await sql`update file set status='ready', review_status='approved' where id=${image}`
    await readMemeConsent(db, me, confirmation)
    // 构建时写死的 MEME_GENERATION（vite define），生产首发为 closed
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    await expect(submitMemeGeneration(db, me, input, submitMemeMedia)).rejects.toMatchObject({
      code: 'GENERATION_CLOSED',
      status: 503,
    })
    expect(start).not.toHaveBeenCalled()
    expect(await scoped(db, me).count(aiTask)).toBe(0)
    expect(await getCreditBalance(db, me)).toMatchObject({ available: 20, held: 0 })
    const networkHash = await memeNetworkHash('198.51.100.11', networkSecret)
    expect(
      await sql`select 1 from free_generation_usage where scope_key=${'net:' + networkHash}`,
    ).toHaveLength(0)
  })
  it('时装秀只收本人照：缺本人确认、或复用只为别的梗确认过的图片都拒收；确认后放行', async () => {
    await sql`update file set status='ready', review_status='approved' where id=${image}`
    await readMemeConsent(db, me, confirmation)
    const submit = vi.fn(async () => ({ taskId: newId(), lane: 'paid' as const }))
    const fashion = { ...input, memeId: 'fashion-show' }
    for (const selfConfirmed of [undefined, false])
      await expect(
        submitMemeGeneration(db, me, { ...fashion, selfConfirmed }, submit),
      ).rejects.toMatchObject({ code: 'RIGHTS_NOT_CONFIRMED', status: 400 })
    // 图片已为跳舞上传并确认，只在提交里声称本人不算数
    await expect(
      submitMemeGeneration(db, me, { ...fashion, selfConfirmed: true }, submit),
    ).rejects.toMatchObject({ code: 'TERMS_NOT_ACCEPTED', status: 409 })
    expect(submit).not.toHaveBeenCalled()

    // 别人不能替这张图片确认，也不留下记录
    await expect(
      readMemeConsent(db, other, { ...confirmation, selfConfirmed: true }),
    ).rejects.toMatchObject({ status: 404 })
    for (let round = 0; round < 2; round++)
      await readMemeConsent(db, me, { ...confirmation, selfConfirmed: true })
    expect(
      await sql`select user_id from user_consent where file_id=${image} and version=${MEME_SELF_PHOTO_VERSION}`,
    ).toEqual([{ user_id: me }])
    await submitMemeGeneration(db, me, { ...fashion, selfConfirmed: true }, submit)
    // 其他梗不需要本人确认
    await submitMemeGeneration(db, me, input, submit)
    expect(submit).toHaveBeenCalledTimes(2)
  })
  it('已审图片映射为模型的原生字段；用户只能看到自己任务的公开结果', async () => {
    await sql`update file set status='ready', review_status='approved' where id=${image}`
    const accepted = await readMemeConsent(db, me, confirmation)
    expect(await readMemeConsent(db, me, confirmation)).toEqual(accepted)
    const { taskId, lane } = await submitMemeGeneration(db, me, input, submitMemeMedia)
    expect(lane).toBe('free')
    expect(start).toHaveBeenCalledWith({ id: taskId, params: { taskId } })
    const tenant = scoped(db, me)
    expect((await tenant.findById(aiTask, taskId)).input).toMatchObject({
      params: { prompt: fixturePrompt, reference_image: image },
      userPrompt: 'meme:dance',
    })
    await expect(readMemeTask(db, other, taskId)).rejects.toMatchObject({ status: 404 })
    expect(await readMemeTask(db, me, taskId)).toEqual({
      status: 'queued',
      picture: { fileId: image, url: `/api/files/${image}?workspaceId=${me}` },
      memeId: 'dance',
      aheadCount: 0,
      etaSeconds: null,
      error: null,
      video: null,
    })
    // 快照中其他值即使碰巧是文件 id，也不能作为图片；旧绑定、跨所有者或已过期的图片都不展示。
    const original = (await tenant.findById(aiTask, taskId)).input
    for (const fileParams of [[], ['different'], ['reference_image', 'different']]) {
      await tenant.updateById(aiTask, taskId, { input: { ...original, fileParams } })
      expect((await readMemeTask(db, me, taskId)).picture).toBeNull()
    }
    await tenant.updateById(aiTask, taskId, { input: original })
    await tenant.updateById(file, image, { reviewStatus: 'blocked' })
    expect((await readMemeTask(db, me, taskId)).picture).toBeNull()
    await expect(submitMemeGeneration(db, me, input, submitMemeMedia)).rejects.toMatchObject({
      code: 'UPLOAD_BLOCKED',
    })
    await tenant.updateById(file, image, { reviewStatus: 'approved' })
    await sql`update file set workspace_id=${other} where id=${image}`
    expect((await readMemeTask(db, me, taskId)).picture).toBeNull()
    await sql`update file set workspace_id=${me} where id=${image}`
    await tenant.updateById(file, image, { userId: other })
    expect((await readMemeTask(db, me, taskId)).picture).toBeNull()
    await tenant.updateById(file, image, { userId: me, deletedAt: new Date() })
    expect((await readMemeTask(db, me, taskId)).picture).toBeNull()
    const output = newId()
    await tenant.insert(file, {
      id: output,
      sourceTaskId: taskId,
      purpose: 'ai_output',
      status: 'ready',
      userId: me,
      mime: 'video/mp4',
      size: 12,
      r2Key: `ws/${me}/${output}`,
    })
    await tenant.updateById(aiTask, taskId, { status: 'succeeded' })
    expect(await readMemeTask(db, me, taskId)).toEqual({
      status: 'succeeded',
      picture: null,
      memeId: 'dance',
      aheadCount: null,
      etaSeconds: null,
      error: null,
      video: { fileId: output, downloadUrl: `/api/files/${output}?workspaceId=${me}` },
    })
    await tenant.updateById(file, output, { reviewStatus: 'blocked' })
    expect(await readMemeTask(db, me, taskId)).toMatchObject({ status: 'succeeded', video: null })
  })
  it('失败任务只有在预扣实际释放后才显示已退分', async () => {
    const taskId = newId()
    const tenant = scoped(db, me)
    await tenant.insert(aiTask, {
      id: taskId,
      userId: me,
      memeId: 'dance',
      modelKey: 'meme-dance',
      provider: 'mock',
      providerRequestKey: taskId,
      kind: 'video',
      input: {},
      pricing: { mode: 'per_call', credits: 1 },
      deadlineAt: new Date(),
      status: 'failed',
    })
    const refunded = async () => (await readMemeTask(db, me, taskId)).error?.refunded
    expect(await refunded()).toBe(false)
    const reservation = await hold(db, {
      workspaceId: me,
      userId: me,
      refType: 'ai_task',
      refId: taskId,
      amount: 1,
    })
    await tenant.updateById(aiTask, taskId, { holdId: reservation.id })
    expect(await refunded()).toBe(false)
    await release(db, { workspaceId: me, holdId: reservation.id })
    expect(await refunded()).toBe(true)
  })
})
