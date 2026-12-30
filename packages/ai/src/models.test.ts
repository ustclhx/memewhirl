import type { AiModel } from '@memewhirl/db'
import { DEFAULT_FREE_FEATURES, type Entitlements, UPGRADE_REQUIRED } from '@memewhirl/entitlements'
import { AppError } from '@memewhirl/shared'
import { describe, expect, it } from 'vitest'
import {
  ACCEPTANCE_FAULT_INVALID,
  type AcceptanceFaultMode,
  parseAcceptanceFault,
} from './fault.ts'
import { validateMediaParams } from './media/input.ts'
import {
  defaultPricing,
  invalidateModelCache,
  listAvailableModels,
  MODEL_CACHE_KEY,
  MODEL_CACHE_TTL_SECONDS,
  MODEL_UNAVAILABLE,
  type ModelCache,
  type ModelStore,
  modelValues,
  requireAvailableModel,
  resolveModelCandidates,
} from './models.ts'
import { PricingError } from './pricing.ts'

function row(overrides: Partial<AiModel> & Pick<AiModel, 'id' | 'key'>): AiModel {
  return {
    kind: 'text',
    displayName: null,
    provider: 'openai',
    providerModelId: overrides.key,
    pricing: { mode: 'token', inputPer1k: 2, outputPer1k: 8 },
    minPlanFeatures: [],
    paramsSchema: null,
    enabled: true,
    supportsTools: false,
    fallbacks: [],
    sort: 0,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  }
}

/** 模拟 ai_model 表：只返回 enabled 的行，与 dbModelStore 的查询条件一致 */
function memoryStore(rows: AiModel[]) {
  let listCalls = 0
  const store: ModelStore = {
    async listEnabled() {
      listCalls++
      return rows.filter((r) => r.enabled).sort((a, b) => a.sort - b.sort)
    },
    async findEnabled(id) {
      return rows.find((r) => r.id === id && r.enabled)
    },
    async findByKeys(keys) {
      return rows.filter((r) => keys.includes(r.key))
    },
  }
  return { store, rows, listCalls: () => listCalls }
}

function memoryCache() {
  const data = new Map<string, string>()
  const ttls: (number | undefined)[] = []
  const cache: ModelCache = {
    async get(key) {
      return data.get(key) ?? null
    },
    async put(key, value, options) {
      data.set(key, value)
      ttls.push(options?.expirationTtl)
    },
    async delete(key) {
      data.delete(key)
    },
  }
  return { cache, data, ttls }
}

const plan = (models: string[]): Entitlements => ({
  key: 'pro',
  sort: 1,
  features: { ...DEFAULT_FREE_FEATURES, models },
})
const all = plan(['*'])

function faultRow(mode: AcceptanceFaultMode = 'chat-before-stream'): AiModel {
  return row({
    id: 'fault',
    key: `acceptance-fault-${mode}`,
    provider: 'deepseek',
    providerModelId: 'deepseek-flash',
    paramsSchema: { 'x-acceptance-fault': { mode } },
  })
}

describe('parseAcceptanceFault', () => {
  it('只接受与指定 Provider、种类和模型配对的十一个模式', () => {
    const modes: AcceptanceFaultMode[] = [
      'workers-error',
      'workers-timeout',
      'fal-callback-lost',
      'fal-callback-early',
      'fal-submit-response-lost',
      'fal-provider-error',
      'fal-timeout',
      'fal-rate-limited',
      'fal-failover-job-failed',
      'chat-before-stream',
      'chat-mid-stream',
    ]
    for (const mode of modes) {
      const model = faultRow(mode)
      const paired = mode.startsWith('workers-')
        ? {
            ...model,
            kind: 'image' as const,
            provider: 'workers-ai',
            providerModelId: '@cf/black-forest-labs/flux-1-schnell',
          }
        : mode.startsWith('fal-')
          ? {
              ...model,
              kind: 'image' as const,
              provider: 'fal',
              providerModelId: 'fal-ai/flux/schnell',
            }
          : model
      expect(parseAcceptanceFault(paired)).toEqual({ mode })
      for (const invalid of [
        { ...paired, provider: 'openai' },
        { ...paired, kind: 'video' as const },
        { ...paired, providerModelId: 'other-model' },
      ])
        expect(() => parseAcceptanceFault(invalid)).toThrow(
          expect.objectContaining({ code: ACCEPTANCE_FAULT_INVALID }),
        )
    }
    expect(parseAcceptanceFault(row({ id: 'normal', key: 'normal' }))).toBeUndefined()
  })

  it('半配置、未知模式和请求可调策略都拒绝，不降级为普通模型', () => {
    for (const invalid of [
      { ...faultRow(), paramsSchema: null },
      { ...faultRow(), key: 'normal' },
      { ...faultRow(), paramsSchema: { 'x-acceptance-fault': undefined } },
      { ...faultRow(), paramsSchema: { 'x-acceptance-fault': { mode: 'unknown' } } },
      {
        ...faultRow(),
        paramsSchema: { 'x-acceptance-fault': { mode: 'chat-mid-stream', deadline: 1 } },
      },
    ])
      expect(() => parseAcceptanceFault(invalid)).toThrow(
        expect.objectContaining({ code: ACCEPTANCE_FAULT_INVALID }),
      )
  })
})

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(AppError)
  return error as AppError
}

describe('listAvailableModels', () => {
  it('展示已配置的显示名，未配置或旧缓存缺字段时回退到 key', async () => {
    const { store } = memoryStore([
      row({ id: 'm1', key: 'flux', displayName: 'FLUX 快速' }),
      row({ id: 'm2', key: 'gpt-a' }),
    ])
    const { cache, data } = memoryCache()
    const ctx = { store, cache }
    const expected = [
      { key: 'flux', displayName: 'FLUX 快速' },
      { key: 'gpt-a', displayName: 'gpt-a' },
    ]
    expect(await listAvailableModels(ctx, plan(['flux', 'gpt-a']))).toMatchObject(expected)

    const [named, unnamed] = JSON.parse(data.get(MODEL_CACHE_KEY) ?? '[]')
    delete unnamed.displayName
    data.set(MODEL_CACHE_KEY, JSON.stringify([named, unnamed]))
    expect(await listAvailableModels(ctx, all)).toMatchObject(expected)
  })

  it('完整注册表缓存每次按故障权限过滤，任一闸门缺失均隐藏且不影响正常模型', async () => {
    for (const adminFirst of [true, false]) {
      const { store, listCalls } = memoryStore([row({ id: 'normal', key: 'normal' }), faultRow()])
      const { cache, data } = memoryCache()
      const keys = async (faultAccess?: { enabled: boolean; platformAdmin: boolean }) =>
        (await listAvailableModels({ store, cache, faultAccess }, all)).map((model) => model.key)
      const authorized = { enabled: true, platformAdmin: true }
      expect(await keys(adminFirst ? authorized : undefined)).toHaveLength(adminFirst ? 2 : 1)
      expect(await keys(adminFirst ? undefined : authorized)).toHaveLength(adminFirst ? 1 : 2)
      for (const faultAccess of [
        { enabled: false, platformAdmin: true },
        { enabled: true, platformAdmin: false },
      ])
        expect(await keys(faultAccess)).toEqual(['normal'])
      expect(JSON.parse(data.get(MODEL_CACHE_KEY) ?? '[]')).toHaveLength(2)
      expect(listCalls()).toBe(1)
    }
  })

  it('无效故障注册项即使在旧缓存中也不会出现', async () => {
    const invalid = { ...faultRow(), paramsSchema: null }
    const { store } = memoryStore([invalid])
    const { cache, data } = memoryCache()
    const ctx = { store, cache, faultAccess: { enabled: true, platformAdmin: true } }
    expect(await listAvailableModels(ctx, all)).toEqual([])
    data.set(MODEL_CACHE_KEY, JSON.stringify([{ ...invalid, tags: [] }]))
    expect(await listAvailableModels(ctx, all)).toEqual([])
  })

  it('按当前目标能力过滤 Workers AI，缓存不被目标过滤结果污染', async () => {
    for (const firstWorkersAi of [true, false]) {
      const { store, listCalls } = memoryStore([
        row({ id: 'm1', key: 'gpt-a' }),
        row({ id: 'm2', key: 'flux', kind: 'image', provider: 'workers-ai', sort: 1 }),
      ])
      const { cache } = memoryCache()
      const keys = async (workersAi: boolean) =>
        (await listAvailableModels({ store, cache, workersAi }, all)).map((model) => model.key)
      expect(await keys(firstWorkersAi)).toEqual(firstWorkersAi ? ['gpt-a', 'flux'] : ['gpt-a'])
      expect(await keys(!firstWorkersAi)).toEqual(firstWorkersAi ? ['gpt-a'] : ['gpt-a', 'flux'])
      expect(listCalls()).toBe(1)
    }
  })

  it('停用模型不出现在列表中', async () => {
    const { store } = memoryStore([
      row({ id: 'm1', key: 'gpt-a' }),
      row({ id: 'm2', key: 'gpt-b', enabled: false }),
    ])
    const models = await listAvailableModels({ store }, all)
    expect(models.map((m) => m.key)).toEqual(['gpt-a'])
  })

  it('按空间权益过滤：模型 key 或标签匹配 plan.features.models', async () => {
    const { store } = memoryStore([
      row({ id: 'm1', key: 'gpt-a', sort: 1 }),
      row({ id: 'm2', key: 'claude-b', minPlanFeatures: ['premium'], sort: 2 }),
      row({ id: 'm3', key: 'flux', kind: 'image', sort: 3 }),
    ])
    expect((await listAvailableModels({ store }, plan(['gpt-a']))).map((m) => m.key)).toEqual([
      'gpt-a',
    ])
    expect((await listAvailableModels({ store }, plan(['premium']))).map((m) => m.key)).toEqual([
      'claude-b',
    ])
    expect(await listAvailableModels({ store }, plan([]))).toEqual([])
    expect(
      (await listAvailableModels({ store }, all, { kind: 'image' })).map((m) => m.key),
    ).toEqual(['flux'])
  })

  it('Agent 选模在每次请求按当前工具调用标记、文本类型和空间权益过滤', async () => {
    const text = row({ id: 'm1', key: 'tool-text', supportsTools: true })
    const { store, rows } = memoryStore([
      text,
      row({ id: 'm2', key: 'plain-text' }),
      row({ id: 'm3', key: 'image', kind: 'image', supportsTools: true }),
      row({ id: 'm4', key: 'disabled', enabled: false, supportsTools: true }),
    ])
    const { cache, data } = memoryCache()
    const ctx = { store, cache }
    const options = { requiresTools: true }
    await listAvailableModels(ctx, all)
    const cached = data.get(MODEL_CACHE_KEY)

    expect((await listAvailableModels(ctx, all, options)).map((model) => model.key)).toEqual([
      'tool-text',
    ])
    expect(await listAvailableModels(ctx, plan(['plain-text']), options)).toEqual([])
    rows[0] = { ...text, supportsTools: false }
    expect(await listAvailableModels(ctx, all, options)).toEqual([])
    expect(data.get(MODEL_CACHE_KEY)).toBe(cached)
  })

  it('计费方式不合法的模型不出现在列表中', async () => {
    const { store } = memoryStore([
      row({ id: 'm1', key: 'gpt-a', pricing: { mode: 'per_call', credits: 1 } }),
    ])
    expect(await listAvailableModels({ store }, all)).toEqual([])
  })

  it('命中缓存时不再查库，失效后重新读取', async () => {
    const { store, rows, listCalls } = memoryStore([row({ id: 'm1', key: 'gpt-a' })])
    const { cache, data, ttls } = memoryCache()
    const ctx = { store, cache }

    expect((await listAvailableModels(ctx, all)).map((m) => m.key)).toEqual(['gpt-a'])
    expect(listCalls()).toBe(1)
    expect(data.has(MODEL_CACHE_KEY)).toBe(true)
    expect(ttls).toEqual([MODEL_CACHE_TTL_SECONDS])

    // 后台停用后、失效前：仍返回缓存内容，不查库
    rows[0] = row({ id: 'm1', key: 'gpt-a', enabled: false })
    expect((await listAvailableModels(ctx, all)).map((m) => m.key)).toEqual(['gpt-a'])
    expect(listCalls()).toBe(1)

    await invalidateModelCache(cache)
    expect(await listAvailableModels(ctx, all)).toEqual([])
    expect(listCalls()).toBe(2)
  })

  it('权益过滤在缓存之后进行，不同空间共享同一份缓存', async () => {
    const { store, listCalls } = memoryStore([
      row({ id: 'm1', key: 'gpt-a' }),
      row({ id: 'm2', key: 'gpt-b' }),
    ])
    const { cache } = memoryCache()
    expect(await listAvailableModels({ store, cache }, plan(['gpt-a']))).toHaveLength(1)
    expect(await listAvailableModels({ store, cache }, all)).toHaveLength(2)
    expect(listCalls()).toBe(1)
  })
})

describe('模型缓存回填失败', () => {
  it.each([
    ['同键限流 429', new AppError('CACHE_UNAVAILABLE', 'Cache is unavailable', { status: 503 })],
    ['5xx', new Error('KV PUT failed: 503')],
  ])('%s：照样返回已查到并按权限筛选的模型', async (_name, error) => {
    const { store } = memoryStore([row({ id: 'm1', key: 'gpt-a' }), row({ id: 'm2', key: 'flux' })])
    const cache: ModelCache = {
      get: async () => null,
      put: async () => {
        throw error
      },
      delete: async () => {},
    }
    expect(
      (await listAvailableModels({ store, cache }, plan(['gpt-a']))).map((model) => model.key),
    ).toEqual(['gpt-a'])
  })

  it('有后台任务能力时不等回填写完', async () => {
    const { store } = memoryStore([row({ id: 'm1', key: 'gpt-a' })])
    const tasks: Promise<unknown>[] = []
    const cache: ModelCache = {
      get: async () => null,
      put: () => new Promise<void>(() => {}),
      delete: async () => {},
    }
    const models = await listAvailableModels(
      { store, cache, background: { waitUntil: (task) => tasks.push(task) } },
      all,
    )
    expect(models.map((model) => model.key)).toEqual(['gpt-a'])
    expect(tasks).toHaveLength(1)
  })
})

describe('requireAvailableModel', () => {
  it('直接调用重新核验故障授权与当前配置，列表缓存不能授权或复活停用模型', async () => {
    const { store, rows } = memoryStore([faultRow()])
    const { cache } = memoryCache()
    const faultAccess = { enabled: true, platformAdmin: true }
    const ctx = { store, cache, faultAccess }
    await listAvailableModels(ctx, all)
    expect(await requireAvailableModel(ctx, all, 'fault')).toMatchObject({ id: 'fault' })
    for (const denied of [
      undefined,
      { enabled: false, platformAdmin: true },
      { enabled: true, platformAdmin: false },
    ])
      expect(
        (await rejection(requireAvailableModel({ store, faultAccess: denied }, all, 'fault'))).code,
      ).toBe(MODEL_UNAVAILABLE)
    expect((await rejection(requireAvailableModel(ctx, plan([]), 'fault'))).code).toBe(
      UPGRADE_REQUIRED,
    )
    rows[0] = { ...faultRow(), paramsSchema: null }
    expect((await rejection(requireAvailableModel(ctx, all, 'fault'))).code).toBe(MODEL_UNAVAILABLE)
    rows[0] = { ...faultRow(), enabled: false }
    expect((await rejection(requireAvailableModel(ctx, all, 'fault'))).code).toBe(MODEL_UNAVAILABLE)
  })

  it('当前目标缺少 Workers AI 能力时明确拒绝，CF 和原调用方保持可用', async () => {
    const { store } = memoryStore([row({ id: 'm1', key: 'flux', provider: 'workers-ai' })])
    const error = await rejection(requireAvailableModel({ store, workersAi: false }, all, 'm1'))
    expect(error).toMatchObject({
      code: MODEL_UNAVAILABLE,
      status: 404,
      message: 'Workers AI is not available on this runtime',
    })
    expect(await requireAvailableModel({ store, workersAi: true }, all, 'm1')).toMatchObject({
      key: 'flux',
    })
    expect(await requireAvailableModel({ store }, all, 'm1')).toMatchObject({ key: 'flux' })
  })

  it('返回已启用且有权限的模型及其定价快照', async () => {
    const { store } = memoryStore([row({ id: 'm1', key: 'gpt-a' })])
    const model = await requireAvailableModel({ store }, all, 'm1')
    expect(model.key).toBe('gpt-a')
    expect(model.pricing).toEqual({ mode: 'token', inputPer1k: 2, outputPer1k: 8 })
  })

  it('调用需要工具能力时按实时标记拒绝，普通调用仍可用', async () => {
    const text = row({ id: 'm1', key: 'tool-text', supportsTools: true })
    const { store, rows } = memoryStore([text])
    const ctx = { store }
    const options = { requiresTools: true }

    expect(await requireAvailableModel(ctx, all, text.id, options)).toMatchObject({
      id: text.id,
    })
    expect((await rejection(requireAvailableModel(ctx, plan([]), text.id, options))).code).toBe(
      UPGRADE_REQUIRED,
    )

    rows[0] = { ...text, supportsTools: false }
    expect(await rejection(requireAvailableModel(ctx, all, text.id, options))).toMatchObject({
      code: MODEL_UNAVAILABLE,
      status: 404,
    })
    expect(await requireAvailableModel(ctx, all, text.id)).toMatchObject({ id: text.id })
  })

  it('停用模型被拒绝，即使列表缓存中仍有该模型', async () => {
    const { store, rows } = memoryStore([row({ id: 'm1', key: 'gpt-a' })])
    const { cache } = memoryCache()
    await listAvailableModels({ store, cache }, all)
    rows[0] = row({ id: 'm1', key: 'gpt-a', enabled: false })

    const error = await rejection(requireAvailableModel({ store }, all, 'm1'))
    expect(error.code).toBe(MODEL_UNAVAILABLE)
    expect(error.status).toBe(404)
  })

  it('不存在的模型与停用模型返回同样的错误', async () => {
    const { store } = memoryStore([])
    expect((await rejection(requireAvailableModel({ store }, all, 'missing'))).code).toBe(
      MODEL_UNAVAILABLE,
    )
  })

  it('权益不允许的模型被拒绝', async () => {
    const { store } = memoryStore([row({ id: 'm1', key: 'gpt-a' })])
    const error = await rejection(requireAvailableModel({ store }, plan(['other']), 'm1'))
    expect(error.code).toBe(UPGRADE_REQUIRED)
    expect(error.status).toBe(403)
  })
})

describe('defaultPricing', () => {
  it('按模板配置的 ai.defaultPricingMode 预填计费方式', () => {
    const modes = { text: 'token', image: 'per_call', video: 'per_unit' } as const
    expect(defaultPricing('text', modes).mode).toBe('token')
    expect(defaultPricing('image', modes).mode).toBe('per_call')
    expect(defaultPricing('video', modes)).toMatchObject({ mode: 'per_unit', unit: 'second' })
    expect(defaultPricing('text', { ...modes, text: 'per_call' })).toMatchObject({
      mode: 'per_call',
      chargeOn: 'any_output',
    })
  })
})

describe('modelValues', () => {
  const base = {
    key: ' gpt-a ',
    kind: 'text' as const,
    provider: 'openai',
    providerModelId: 'gpt-a',
    tags: ['premium', ' premium ', ''],
    enabled: true,
    sort: 0,
  }

  it('保存缺少 token 上限的按次文本模型被拒绝', () => {
    expect(() => modelValues({ ...base, pricing: { mode: 'per_call', credits: 1 } })).toThrow(
      PricingError,
    )
  })

  it('按次文本模型带 token 上限时可以保存', () => {
    const pricing = {
      mode: 'per_call',
      credits: 1,
      limits: { maxInputTokens: 8000, maxOutputTokens: 2000 },
    }
    expect(modelValues({ ...base, pricing })).toMatchObject({
      key: 'gpt-a',
      pricing,
      minPlanFeatures: ['premium'],
    })
  })

  it('不合法的计费方式被拒绝', () => {
    expect(() => modelValues({ ...base, pricing: { mode: 'free' } })).toThrow(PricingError)
  })

  it('保存文本模型的工具调用标记，媒体模型关闭标记', () => {
    const pricing = { mode: 'token', inputPer1k: 1, outputPer1k: 1 }
    expect(modelValues({ ...base, pricing, supportsTools: true }).supportsTools).toBe(true)
    expect(
      modelValues({
        ...base,
        pricing: { mode: 'per_call', credits: 1 },
        kind: 'image',
        supportsTools: true,
      }).supportsTools,
    ).toBe(false)
  })

  it('后台保存也拒绝缺元数据的专用 key，合法配对可通过共享校验', () => {
    const model = faultRow()
    const input = { ...model, tags: [] }
    expect(modelValues(input)).toMatchObject({ key: model.key })
    expect(() => modelValues({ ...input, paramsSchema: null })).toThrow(
      expect.objectContaining({ code: ACCEPTANCE_FAULT_INVALID }),
    )
  })
})

describe('silent video model registration', () => {
  const video = {
    key: 'meme',
    kind: 'video' as const,
    provider: 'fal',
    providerModelId: 'fal-ai/silent-video',
    pricing: { mode: 'per_call' as const, credits: 5 },
    tags: [],
    enabled: true,
    sort: 0,
  }
  it.each(['generate_audio', 'audio', 'with_audio', 'enable_audio', 'sound'])(
    'rejects mutable %s even if it defaults to false',
    (name) => {
      expect(() =>
        modelValues({
          ...video,
          paramsSchema: {
            type: 'object',
            properties: { [name]: { type: 'boolean', default: false } },
          },
        }),
      ).toThrow(expect.objectContaining({ code: 'VIDEO_AUDIO_NOT_SUPPORTED' }))
    },
  )
  it.each([
    ['kie', 'veo3.1'],
    ['fal', 'fal-ai/wan-25-preview/text-to-video'],
    ['fal', 'wan/v2.6/image-to-video'],
    ['fal', 'wan/v2.6/reference-to-video'],
    ['fal', 'wan-2.6/text-to-video'],
  ])('rejects a known audio-only %s endpoint %s', (provider, providerModelId) => {
    expect(() =>
      modelValues({
        ...video,
        provider,
        providerModelId,
        paramsSchema: {
          type: 'object',
          properties: { generate_audio: { type: 'boolean', enum: [false] } },
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'VIDEO_AUDIO_NOT_SUPPORTED' }))
  })
  it.each(['image-to-video', 'reference-to-video'])(
    'requires the native generate_audio lock on Wan 2.6 %s Flash',
    (mode) => {
      const model = { ...video, providerModelId: `wan/v2.6/${mode}/flash` }
      for (const properties of [{}, { sound: { type: 'boolean', enum: [false] } }]) {
        expect(() =>
          modelValues({ ...model, paramsSchema: { type: 'object', properties } }),
        ).toThrow(expect.objectContaining({ code: 'VIDEO_AUDIO_NOT_SUPPORTED' }))
      }
      expect(
        modelValues({
          ...model,
          paramsSchema: {
            type: 'object',
            properties: { generate_audio: { type: 'boolean', enum: [false] } },
          },
        }).providerModelId,
      ).toBe(model.providerModelId)
    },
  )
  describe('yir.ai', () => {
    const silent = { generate_audio: { type: 'boolean', enum: [false] } }
    const limit = { max_cost: { type: 'string', enum: ['0.35'], default: '0.35' } }
    const save = (providerModelId: string, properties: Record<string, unknown>) =>
      modelValues({
        ...video,
        provider: 'yir',
        providerModelId,
        paramsSchema: { type: 'object', properties },
      })

    it.each([
      'pixverse/pixverse-v6',
      'pixverse/pixverse-v7',
      'alibaba/wan-3.0',
      'minimax/hailuo-2.3-fast',
    ])('accepts %s only with a locked generate_audio switch', (id) => {
      expect(save(id, { ...silent, ...limit }).providerModelId).toBe(id)
      for (const properties of [limit, { ...limit, sound: { type: 'boolean', enum: [false] } }])
        expect(() => save(id, properties)).toThrow(
          expect.objectContaining({ code: 'VIDEO_AUDIO_NOT_SUPPORTED' }),
        )
    })

    it('accepts a full reference-to-video registration charged per call', () => {
      const fixed = (type: string, value: unknown) => ({ type, enum: [value], default: value })
      const values = modelValues({
        ...video,
        provider: 'yir',
        providerModelId: 'pixverse/pixverse-v7',
        pricing: { mode: 'per_call', credits: 20 },
        paramsSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['prompt', 'reference_image'],
          properties: {
            prompt: { type: 'string', maxLength: 5000 },
            reference_image: {
              type: 'string',
              format: 'file',
              'x-standard': { param: 'image' },
            },
            resolution: fixed('string', '480p'),
            duration: fixed('integer', 8),
            aspect_ratio: fixed('string', '9:16'),
            ...silent,
            ...limit,
          },
        },
      })
      expect(values.pricing).toEqual({ mode: 'per_call', credits: 20 })
    })

    it.each([
      'minimax/minimax-h3',
      'minimax/minimax-h3-lite',
      'minimax/h3-max-turbo',
      'klingai/kling-4.0',
      'klingai/kling-4.0-flash',
      'klingai/kling-4.5-preview',
      'alibaba/wan-2.6',
      'alibaba/wan-2.7',
      'alibaba/happyhorse-1.1',
      'bfl/flux-3.1-video-fast',
      'meta/muse-video',
      'meta/muse-video-2.0',
      'spacexai/grok-imagine-video-1.5-lite',
      'heygen/heygen-video-1',
      'lightricks/ltx-2.5-pro',
      'google/gemini-omni-video',
      // 别名没有厂商前缀，无法核对是否有声
      'wan-2.6',
    ])('rejects %s even with audio switched off', (id) => {
      expect(() => save(id, { ...silent, ...limit })).toThrow(
        expect.objectContaining({ code: 'VIDEO_AUDIO_NOT_SUPPORTED' }),
      )
    })

    it.each([
      {},
      { max_cost: { type: 'string', default: '0.35' } },
      { max_cost: { type: 'string', enum: ['0.35', '9'], default: '0.35' } },
      { max_cost: { type: 'string', enum: ['0.35'] } },
      { max_cost: { type: 'string', enum: ['0'], default: '0' } },
    ])('requires one fixed max_cost (%#)', (properties) => {
      expect(() => save('pixverse/pixverse-v6', { ...silent, ...properties })).toThrow(
        expect.objectContaining({ code: 'MEDIA_SPEND_LIMIT_REQUIRED' }),
      )
    })
  })
  it('excludes a previously enabled unsafe Flash model from primary and fallback execution', async () => {
    const invalid = row({
      ...video,
      id: 'legacy',
      providerModelId: 'wan/v2.6/image-to-video/flash',
    })
    const primary = row({
      ...video,
      key: 'safe',
      id: 'primary',
      provider: 'replicate',
      fallbacks: [{ modelKey: invalid.key }],
    })
    const { store } = memoryStore([invalid, primary])
    await expect(requireAvailableModel({ store }, all, invalid.id)).rejects.toMatchObject({
      code: MODEL_UNAVAILABLE,
    })
    const available = await requireAvailableModel({ store }, all, primary.id)
    expect((await resolveModelCandidates({ store }, available)).map((model) => model.key)).toEqual([
      primary.key,
    ])
  })
  it('allows a dedicated silent tier in the same model family', () => {
    expect(
      modelValues({ ...video, providerModelId: 'wan/v2.6/image-to-video/no-audio' }).provider,
    ).toBe('fal')
  })
  it.each([{ enum: [false] }, { default: false, readOnly: true }])(
    'passes the locked switch to the provider even when omitted',
    (lock) => {
      const paramsSchema = { type: 'object', properties: { sound: { type: 'boolean', ...lock } } }
      expect(modelValues({ ...video, paramsSchema }).provider).toBe('fal')
      expect(validateMediaParams(paramsSchema, {}, 'video').params).toEqual({ sound: false })
      expect(() => validateMediaParams(paramsSchema, { sound: true }, 'video')).toThrow()
    },
  )
})
