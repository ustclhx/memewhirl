import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSyncMediaProvider } from './provider.ts'
import {
  getMediaOutputHosts,
  getMediaProviderDefinition,
  requireMediaProviderDefinition,
} from './registry.ts'
import { createTaskMediaProvider } from './runtime.ts'
import { WORKERS_AI_IMAGE_MODEL } from './workers-ai.ts'

describe('媒体服务商注册表', () => {
  it('未知、禁用与缺绑定的服务商均不能创建实例', () => {
    expect(() => requireMediaProviderDefinition('unknown', {})).toThrow('not enabled')
    expect(() =>
      requireMediaProviderDefinition('fal', { FAL_KEY: 'fixture' }, ['workers-ai']),
    ).toThrow('not enabled')
    expect(() => requireMediaProviderDefinition('workers-ai', {})).toThrow('not configured')
    expect(() => requireMediaProviderDefinition('fal', {})).toThrow('not configured')
  })

  it('fal 保持异步契约和原白名单，Workers AI 仅需绑定并返回同步实例', () => {
    const fal = requireMediaProviderDefinition('fal', { FAL_KEY: 'fixture' }).create(
      { FAL_KEY: 'fixture' },
      { modelId: 'fal-ai/fixture' },
    )
    expect(isSyncMediaProvider(fal)).toBe(false)
    expect(fal.capabilities.idempotentSubmit).toBe(false)
    expect(getMediaOutputHosts('fal')).toEqual(['fal.media', 'v3.fal.media', 'v3b.fal.media'])
    const env = { AI: { run: async () => ({ image: '' }) } }
    const sync = requireMediaProviderDefinition('workers-ai', env).create(env, {
      modelId: WORKERS_AI_IMAGE_MODEL,
    })
    expect(isSyncMediaProvider(sync)).toBe(true)
    expect(getMediaOutputHosts('workers-ai')).toEqual([])
  })
  it('Replicate 两个密钥都有才算已配置，产出白名单为精确主机', () => {
    const env = { REPLICATE_API_TOKEN: 'fixture', REPLICATE_WEBHOOK_SECRET: 'whsec_Zml4dHVyZQ==' }
    expect(() =>
      requireMediaProviderDefinition('replicate', { REPLICATE_API_TOKEN: 'fixture' }),
    ).toThrow('not configured')
    expect(() =>
      requireMediaProviderDefinition('replicate', {
        REPLICATE_WEBHOOK_SECRET: 'whsec_Zml4dHVyZQ==',
      }),
    ).toThrow('not configured')
    expect(() => requireMediaProviderDefinition('replicate', env, ['fal', 'workers-ai'])).toThrow(
      'not enabled',
    )
    const replicate = requireMediaProviderDefinition('replicate', env).create(env, {
      modelId: 'black-forest-labs/flux-schnell',
    })
    expect(isSyncMediaProvider(replicate)).toBe(false)
    expect(replicate.capabilities.idempotentSubmit).toBe(false)
    expect(getMediaOutputHosts('replicate')).toEqual(['replicate.delivery'])
  })
})

describe('模拟视频服务商', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['staging', undefined],
    ['staging', 'disabled'],
    ['production', 'enabled'],
    ['unknown', 'enabled'],
    [undefined, 'enabled'],
  ])('构建 %s、开关 %s 时拒绝选择与直接创建', (build, flag) => {
    vi.stubGlobal('__DEPLOY_ENV__', build)
    const env = { MEDIA_MOCK: flag, SENTRY_ENVIRONMENT: 'staging' }
    expect(() => requireMediaProviderDefinition('mock', env)).toThrow('not configured')
    const definition = getMediaProviderDefinition('mock')
    expect(() => definition?.create(env, { modelId: 'fixture' })).toThrow('not configured')
  })

  it.each([undefined, 'disabled', 'enabled'])(
    '预发梗任务重建时即使已配置真实模型也不会选择它（模拟开关 %s）',
    (flag) => {
      vi.stubGlobal('__DEPLOY_ENV__', 'staging')
      const env = { MEDIA_MOCK: flag, FAL_KEY: 'fixture' }
      const task = {
        memeId: 'dance',
        provider: 'fal',
        input: {
          providerModelId: 'fixture',
          params: {},
          unitsLimit: 1,
          fileParams: [],
          storageBytes: 1,
        },
      }
      expect(() => createTaskMediaProvider(env, task)).toThrow('requires a mock model')
    },
  )

  it('预发构建即使使用生产监控标签也能读取模拟视频', async () => {
    vi.stubGlobal('__DEPLOY_ENV__', 'staging')
    const env = { MEDIA_MOCK: 'enabled', SENTRY_ENVIRONMENT: 'production' }
    const readMockVideo = async () => new Blob(['example']).stream()
    const definition = requireMediaProviderDefinition('mock', env)
    const provider = definition.create(env, { modelId: 'fixture', readMockVideo })
    if (!isSyncMediaProvider(provider)) throw new Error('Expected synchronous video')
    const result = await provider.run({ modelId: 'fixture', params: {}, idempotencyKey: 'fixture' })
    expect(result.outputs[0]?.mime).toBe('video/mp4')
    expect(await new Response(result.outputs[0]?.body as ReadableStream).text()).toBe('example')
  })
})
