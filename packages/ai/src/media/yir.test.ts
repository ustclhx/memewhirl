import { afterEach, describe, expect, it, vi } from 'vitest'
import { canFailover } from '../failover/failure.ts'
import fixtures from './fixtures/yir.documented.json'
import { validateMediaParams } from './input.ts'
import { getMediaOutputHosts, requireMediaProviderDefinition } from './registry.ts'
import * as yir from './yir.ts'
import { createYirMediaProvider, YirProviderError, yirRequestFailureKind } from './yir.ts'

const modelId = 'pixverse/pixverse-v6'
const secret = 'test-placeholder-signing-secret'
const jobId = fixtures.submit.id
const now = 1_798_637_400_000
const timestamp = String(now / 1000)
const photo = 'https://files.memewhirl.com/photo.jpg?signature=fixture'

/** 与后台登记相同的平面参数：图片字段名即角色，声音与上限锁定为单值 */
const paramsSchema = {
  type: 'object',
  properties: {
    prompt: { type: 'string' },
    reference_image: { type: 'string', format: 'file', 'x-standard': { param: 'image' } },
    duration: { type: 'integer', enum: [8], default: 8 },
    resolution: { type: 'string', enum: ['720p'], default: '720p' },
    aspect_ratio: { type: 'string', enum: ['9:16'], default: '9:16' },
    generate_audio: { type: 'boolean', enum: [false] },
    n: { type: 'integer', enum: [1], default: 1 },
    max_cost: { type: 'string', enum: ['0.35'], default: '0.35' },
  },
  required: ['prompt', 'reference_image'],
}
const params = {
  prompt: 'fixture prompt',
  reference_image: photo,
  duration: 8,
  generate_audio: false,
  max_cost: '0.35',
}
const input = { modelId, params, idempotencyKey: 'task-fixture' }

function setup(bodies: unknown[], statuses: number[] = []) {
  const fetch = vi.fn<typeof globalThis.fetch>()
  for (const [index, body] of bodies.entries())
    fetch.mockResolvedValueOnce(Response.json(body, { status: statuses[index] ?? 200 }))
  return {
    fetch,
    provider: createYirMediaProvider({
      apiKey: 'test-placeholder',
      webhookSecret: secret,
      modelId,
      fetch,
      now: () => now,
    }),
  }
}

async function rejection(promise: Promise<unknown>): Promise<YirProviderError> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(YirProviderError)
  return error as YirProviderError
}

const allowOutputHost = () =>
  vi.spyOn(yir.YIR_OUTPUT_HOSTS, 'includes').mockImplementation((host) => host === 'example.com')

afterEach(() => vi.restoreAllMocks())

describe('yir.ai 提交（文档样例夹具）', () => {
  it('平面参数拼成 references，max_cost 提到顶层，带幂等键与回调，不跟随重定向', async () => {
    const { provider, fetch } = setup([fixtures.submit], [202])
    const webhookUrl = 'https://memewhirl.com/webhook?task=task-fixture&sig=test-placeholder'
    const fileId = '01a24168-dadc-74a3-baf6-bba204939fd1'
    const validated = validateMediaParams(
      paramsSchema,
      { prompt: params.prompt, reference_image: fileId },
      'video',
    )
    expect(validated.fileParams).toEqual(['reference_image'])
    const submitted = { ...validated.params, reference_image: photo }
    expect(await provider.submit({ ...input, params: submitted, webhookUrl })).toEqual({ jobId })
    expect(provider.capabilities.idempotentSubmit).toBe(false)
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(String(url)).toBe('https://gateway.yir.ai/v1/videos/generations')
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual' })
    const headers = new Headers(init?.headers)
    expect(headers.get('authorization')).toBe('Bearer test-placeholder')
    expect(headers.get('idempotency-key')).toBe('task-fixture')
    expect(JSON.parse(String(init?.body))).toEqual({
      model: modelId,
      input: {
        type: 'reference',
        prompt: params.prompt,
        references: [{ role: 'reference_image', url: photo }],
      },
      parameters: {
        duration: 8,
        resolution: '720p',
        aspect_ratio: '9:16',
        generate_audio: false,
        n: 1,
      },
      max_cost: '0.35',
      webhook_url: webhookUrl,
    })
  })

  it('first_frame 走首帧图生视频，没有图片时为纯文字', async () => {
    const { reference_image: _image, ...rest } = params
    const { provider, fetch } = setup([fixtures.submit, fixtures.submit], [202, 202])
    await provider.submit({ ...input, params: { ...rest, first_frame: photo } })
    await provider.submit({ ...input, params: rest })
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).input)
    expect(bodies).toEqual([
      {
        type: 'image',
        prompt: params.prompt,
        references: [{ role: 'first_frame', url: photo }],
      },
      { type: 'text', prompt: params.prompt },
    ])
  })

  it.each([
    [
      '缺少静音开关',
      modelId,
      { ...params, generate_audio: undefined },
      'VIDEO_AUDIO_NOT_SUPPORTED',
    ],
    ['要求出声', modelId, { ...params, generate_audio: true }, 'VIDEO_AUDIO_NOT_SUPPORTED'],
    ['必带声音的模型', 'minimax/minimax-h3', params, 'VIDEO_AUDIO_NOT_SUPPORTED'],
    ['没有金额上限', modelId, { ...params, max_cost: undefined }, 'YIR_SPEND_LIMIT_REQUIRED'],
    ['两张图片', modelId, { ...params, first_frame: photo }, 'YIR_INVALID_PARAMS'],
  ])('%s：不发请求，按明确拒绝处理', async (_name, model, bad, code) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const provider = createYirMediaProvider({
      apiKey: 'k',
      webhookSecret: secret,
      modelId: model,
      fetch,
    })
    const error = await rejection(provider.submit({ ...input, modelId: model, params: bad }))
    expect(error).toMatchObject({ code, kind: 'rejected_input', submissionOutcome: 'rejected' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('明确拒绝按错误码分类，不带上游正文', async () => {
    const failed = (code: string, details?: { reason: string }[]) => ({
      error: { code, message: 'upstream text', retryable: false, ...(details ? { details } : {}) },
    })
    for (const [status, body, kind] of [
      [401, failed('YIR_UNAUTHORIZED'), 'auth'],
      [402, fixtures.insufficientBalance, 'auth'],
      [403, failed('YIR_SPEND_LIMIT_EXCEEDED'), 'auth'],
      [429, failed('YIR_RATE_LIMITED'), 'rate_limited'],
      [422, failed('YIR_NO_EXECUTABLE_ROUTE'), 'unavailable'],
      [422, failed('YIR_BUDGET_EXCEEDED'), 'unavailable'],
      [400, failed('YIR_INVALID_REQUEST'), 'rejected_input'],
      [400, failed('YIR_INVALID_REQUEST', [{ reason: 'unavailable' }]), 'unavailable'],
    ] as const) {
      const error = await rejection(setup([body], [status]).provider.submit(input))
      expect(error).toMatchObject({ kind, httpStatus: status, submissionOutcome: 'rejected' })
      expect(error.message).not.toContain(body.error.message)
    }
    expect(yirRequestFailureKind(422)).toBe('unavailable')
    expect(yirRequestFailureKind(402)).toBe('auth')
  })

  it('可能已建任务（断网、5xx、409、任务未找到、回包无效）按不确定处理，不重提不切换', async () => {
    const transport = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('net'))
    const cases = [
      createYirMediaProvider({ apiKey: 'k', webhookSecret: secret, modelId, fetch: transport }),
      setup([{}], [503]).provider,
      setup([{ error: { code: 'YIR_IDEMPOTENCY_CONFLICT' } }], [409]).provider,
      setup([{ error: { code: 'YIR_JOB_NOT_FOUND' } }], [404]).provider,
      setup([{ object: 'job' }], [202]).provider,
    ]
    for (const provider of cases) {
      const error = await rejection(provider.submit(input))
      expect(error).toMatchObject({ kind: 'ambiguous', submissionOutcome: 'ambiguous' })
      // media-runner 把带 4xx 状态的错误当作明确拒绝并立即退分，这里不能带
      expect(error.httpStatus).toBeUndefined()
      expect(canFailover(error.kind)).toBe(false)
    }
  })
})

describe('yir.ai 查询与取消', () => {
  it('映射排队、运行、转存中与成功', async () => {
    allowOutputHost()
    const { provider, fetch } = setup([
      fixtures.submit,
      { ...fixtures.submit, status: 'running' },
      { ...fixtures.submit, status: 'delivering' },
      fixtures.succeeded,
    ])
    expect(await provider.getStatus(jobId)).toEqual({ status: 'queued' })
    expect(await provider.getStatus(jobId)).toEqual({ status: 'running' })
    expect(await provider.getStatus(jobId)).toEqual({ status: 'running' })
    expect(await provider.getStatus(jobId)).toEqual({
      status: 'succeeded',
      result: {
        outputs: [
          {
            url: fixtures.succeeded.result.files[0]?.url,
            mime: 'video/mp4',
            width: 720,
            height: 1280,
            durationSec: 8,
          },
        ],
        usage: { seconds: 8 },
      },
    })
    expect(String(fetch.mock.calls[0]?.[0])).toBe(`https://gateway.yir.ai/v1/jobs/${jobId}`)
  })

  it('要求静音却返回有声视频时判为失败，可切换备用', async () => {
    allowOutputHost()
    const body = { ...fixtures.succeeded, parameter_notices: [fixtures.audioNotice] }
    const status = await setup([body]).provider.getStatus(jobId)
    expect(status).toMatchObject({
      status: 'failed',
      error: { code: 'YIR_AUDIO_INCLUDED', kind: 'provider_error' },
    })
    expect(canFailover('provider_error')).toBe(true)
    // 无关提示不影响成功
    const other = { ...fixtures.audioNotice, name: 'resolution', reason: 'resolution_exceeded' }
    expect(
      await setup([{ ...fixtures.succeeded, parameter_notices: [other] }]).provider.getStatus(
        jobId,
      ),
    ).toMatchObject({ status: 'succeeded' })
  })

  it('失败任务按错误码分类，不带上游说明', async () => {
    for (const [code, kind] of [
      ['YIR_CONTENT_REJECTED', 'content_policy'],
      ['YIR_INPUT_REJECTED', 'rejected_input'],
      ['YIR_EXECUTION_FAILED', 'provider_error'],
      ['YIR_JOB_TIMEOUT', 'provider_error'],
      ['YIR_OUTCOME_TIMEOUT', 'provider_error'],
      ['YIR_RESULT_DELIVERY_FAILED', 'provider_error'],
      ['YIR_INSUFFICIENT_BALANCE', 'auth'],
      ['YIR_NO_EXECUTABLE_ROUTE', 'unavailable'],
    ] as const) {
      const body = { ...fixtures.submit, status: 'failed', error: { code, message: 'secret text' } }
      const status = await setup([body]).provider.getStatus(jobId)
      expect(status).toMatchObject({ status: 'failed', error: { kind } })
      expect(JSON.stringify(status)).not.toContain('secret text')
    }
    expect(
      await setup([{ ...fixtures.submit, status: 'cancelled' }]).provider.getStatus(jobId),
    ).toMatchObject({ status: 'failed', error: { code: 'YIR_CANCELLED' } })
  })

  it('拒绝白名单外主机、非视频、空结果、编号不一致与非法编号', async () => {
    const file = fixtures.succeeded.result.files[0]
    const withFiles = (files: unknown[]) => ({ ...fixtures.succeeded, result: { files } })
    await expect(setup([fixtures.succeeded]).provider.getStatus(jobId)).rejects.toMatchObject({
      message: 'yir.ai output host is not allowed (example.com)',
    })
    allowOutputHost()
    for (const body of [
      withFiles([]),
      withFiles([{ ...file, media_type: 'image/png' }]),
      withFiles([{ ...file, url: 'http://example.com/a.mp4' }]),
      { ...fixtures.succeeded, id: '987' },
    ])
      await expect(setup([body]).provider.getStatus(jobId)).rejects.toThrow(
        'Invalid yir.ai response',
      )
    const { provider, fetch } = setup([])
    await expect(provider.getStatus('../x')).rejects.toThrow('Invalid yir.ai job ID')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('取消请求发到任务的 cancel 地址', async () => {
    const { provider, fetch } = setup([{ ...fixtures.submit, status: 'cancelled' }])
    await provider.cancel?.(jobId)
    expect(fetch.mock.calls[0]?.[0]).toBe(`https://gateway.yir.ai/v1/jobs/${jobId}/cancel`)
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' })
  })
})

describe('yir.ai 回调验签', () => {
  const raw = JSON.stringify(fixtures.succeeded)
  async function signed(options: { body?: string; at?: string; key?: string; id?: string } = {}) {
    const { body = raw, at = timestamp, key = secret, id = 'evt_fixture' } = options
    const encoder = new TextEncoder()
    const imported = await crypto.subtle.importKey(
      'raw',
      encoder.encode(key),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const mac = await crypto.subtle.sign('HMAC', imported, encoder.encode(`${at}.${id}.${body}`))
    return {
      'Yir-Webhook-Id': id,
      'Yir-Webhook-Timestamp': at,
      'Yir-Webhook-Signature': `v1=${btoa(String.fromCharCode(...new Uint8Array(mac)))}`,
    }
  }
  const parse = (headers: Record<string, string>, body = raw) =>
    setup([]).provider.parseWebhook(
      new Request('https://memewhirl.com/cb', { method: 'POST', headers, body }),
      new TextEncoder().encode(body),
    )

  it('签名正确时只返回任务编号，结果以查询为准', async () => {
    expect(await parse(await signed())).toEqual({ jobId })
  })

  it('正文带字节顺序标记时按收到的原始字节验签，解析时才去掉', async () => {
    const body = `\uFEFF${raw}`
    expect(await parse(await signed({ body }), body)).toEqual({ jobId })
    // 标记也在签名范围内：只对去掉标记的正文签名时拒绝
    await expect(parse(await signed(), body)).rejects.toMatchObject({
      code: 'MEDIA_WEBHOOK_INVALID',
    })
  })

  it('密钥不对、改动正文或事件编号、超出 300 秒、缺头与无效正文都拒绝', async () => {
    const good = await signed()
    const { 'Yir-Webhook-Id': _id, ...withoutId } = good
    const cases: [Record<string, string>, string?][] = [
      [await signed({ key: 'wrong' })],
      [good, raw.replace(jobId, '999')],
      [{ ...good, 'Yir-Webhook-Id': 'evt_other' }],
      [await signed({ at: String(Number(timestamp) - 301) })],
      [await signed({ at: String(Number(timestamp) + 301) })],
      [withoutId],
      [{ ...good, 'Yir-Webhook-Signature': good['Yir-Webhook-Signature'].slice(3) }],
      [await signed({ body: '{}' }), '{}'],
      [await signed({ body: 'not json' }), 'not json'],
    ]
    for (const [headers, body] of cases)
      await expect(parse(headers, body)).rejects.toMatchObject({
        code: 'MEDIA_WEBHOOK_INVALID',
        status: 400,
      })
  })
})

describe('yir.ai 注册', () => {
  it('两个密钥都有才算已配置', () => {
    const env = { YIR_API_KEY: 'fixture', YIR_WEBHOOK_SECRET: 'fixture' }
    for (const partial of [{ YIR_API_KEY: 'fixture' }, { YIR_WEBHOOK_SECRET: 'fixture' }])
      expect(() => requireMediaProviderDefinition('yir', partial, ['yir'])).toThrow(
        'not configured',
      )
    expect(
      requireMediaProviderDefinition('yir', env, ['yir']).create(env, { modelId }),
    ).toMatchObject({ id: 'yir' })
    expect(getMediaOutputHosts('yir')).toEqual(yir.YIR_OUTPUT_HOSTS)
    // 只放行完整的账号专用主机名
    for (const host of yir.YIR_OUTPUT_HOSTS)
      expect(host).toMatch(/^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$/)
  })
})
