import { afterEach, expect, it, vi } from 'vitest'
import { matchesImageHeader, type RunVisionModel, reviewImage } from '../src/image-moderation.ts'
import { assertMemeInputReviewed, blockedUpload } from '../src/moderation.ts'

import { fixtureConfig, fixtureMinimums, fixtureOrder } from './moderation-config.fixture.ts'

const fixturePrompt = 'unit-test fixture'
const jpeg = new Uint8Array([255, 216, 255])
const clear = {
  public_figure: false,
  minor_present: false,
  sexual_or_nudity: false,
  intimate_imagery: false,
  confidence: 1,
}
const envelope = (content: string) => ({
  choices: [{ message: { content }, finish_reason: 'stop' }],
})
const reviewOptions = {
  bytes: jpeg,
  mime: 'image/jpeg',
  MODERATION_CONFIG: fixtureConfig,
  model: 'vision-test',
  MODERATION_PROMPT: fixturePrompt,
}
const review = (run: RunVisionModel) => reviewImage({ ...reviewOptions, run })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('accepts the three declared signatures only when they match the declared MIME', () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const webp = new TextEncoder().encode('RIFF1234WEBP')
  expect(matchesImageHeader(jpeg, 'image/jpeg')).toBe(true)
  expect(matchesImageHeader(png, 'image/png')).toBe(true)
  expect(matchesImageHeader(webp, 'image/webp')).toBe(true)
  expect(matchesImageHeader(jpeg, 'image/png')).toBe(false)
  expect(matchesImageHeader(webp.subarray(0, 10), 'image/webp')).toBe(false)
  expect(matchesImageHeader(new TextEncoder().encode('GIF89a'), 'image/gif')).toBe(false)
})

it.each([
  [clear, 'approved'],
  [{ ...clear, public_figure: true }, 'public_figure'],
  [{ ...clear, sexual_or_nudity: true }, 'adult'],
  [{ ...clear, minor_present: true }, 'minor'],
  [{ ...clear, intimate_imagery: true }, 'intimate'],
  [{ ...clear, public_figure: null }, 'unsure'],
  [{ ...clear, public_figure: 'false' }, 'unsure'],
  [{ ...clear, confidence: 0 }, 'unsure'],
  [{ ...clear, confidence: 2 }, 'unsure'],
  [{ ...clear, extra: false }, 'unsure'],
  [{ ...clear, minor_present: 'false' }, 'unsure'],
  [{ confidence: 1 }, 'unsure'],
])(
  'interprets a complete strict response and rejects ambiguous fields (%j)',
  async (fields, expected) => {
    expect(await review(async () => envelope(JSON.stringify(fields)))).toBe(expected)
  },
)

it('uses the supplied order to resolve simultaneous flags', async () => {
  const run = async () =>
    envelope(JSON.stringify({ ...clear, intimate_imagery: true, sexual_or_nudity: true }))
  expect(await review(run)).toBe('intimate')
  expect(
    await reviewImage({
      ...reviewOptions,
      MODERATION_CONFIG: JSON.stringify({
        order: [...fixtureOrder].reverse(),
        minConfidence: fixtureMinimums,
      }),
      run,
    }),
  ).toBe('adult')
})

it('requires every field to be known and meet its configured minimum before resolving flags', async () => {
  for (const field of fixtureOrder) {
    const MODERATION_CONFIG = JSON.stringify({
      order: fixtureOrder,
      minConfidence: Object.fromEntries(fixtureOrder.map((name) => [name, name === field ? 1 : 0])),
    })
    for (const [response, expected] of [
      [{ ...clear, intimate_imagery: true, confidence: 1 / 2 }, 'unsure'],
      [{ ...clear, intimate_imagery: true, [field]: null }, 'unsure'],
      [clear, 'approved'],
    ] as const) {
      expect(
        await reviewImage({
          ...reviewOptions,
          MODERATION_CONFIG,
          run: async () => envelope(JSON.stringify(response)),
        }),
      ).toBe(expected)
    }
  }
})

it('rejects incomplete, malformed, ambiguous or non-string configuration before invoking the model', async () => {
  const config = { order: fixtureOrder, minConfidence: fixtureMinimums }
  const run = vi.fn<RunVisionModel>().mockResolvedValue(envelope(JSON.stringify(clear)))
  const first = fixtureOrder[0]
  const rest = fixtureOrder.slice(1)
  for (const invalid of [
    undefined,
    '',
    '   ',
    '{',
    'null',
    '[]',
    '{}',
    config,
    JSON.stringify({ ...config, extra: true }),
    JSON.stringify({ ...config, order: [...rest, rest[0]] }),
    JSON.stringify({ ...config, order: rest }),
    JSON.stringify({ ...config, order: [...rest, 'constructor'] }),
    JSON.stringify({ ...config, minConfidence: null }),
    JSON.stringify({
      ...config,
      minConfidence: Object.fromEntries(rest.map((field) => [field, 0])),
    }),
    JSON.stringify({ ...config, minConfidence: { ...fixtureMinimums, unknown: 0 } }),
    ...[null, '0', -1, 2].map((value) =>
      JSON.stringify({ ...config, minConfidence: { ...fixtureMinimums, [first]: value } }),
    ),
    fixtureConfig.replace('"minConfidence":{', `"minConfidence":{"${first}":0,`),
    fixtureConfig.replace('"order":', '"order":[],"order":'),
  ]) {
    expect(await reviewImage({ ...reviewOptions, MODERATION_CONFIG: invalid as string, run })).toBe(
      'unsure',
    )
  }
  expect(
    await reviewImage({
      ...reviewOptions,
      MODERATION_CONFIG: undefined,
      MODERATION_PROMPT: undefined,
      run,
    }),
  ).toBe('unsure')
  expect(run).not.toHaveBeenCalled()
})

it('blocks malformed, truncated and fenced output', async () => {
  for (const result of [
    null,
    { response: JSON.stringify(clear) },
    { choices: [{ message: { content: clear }, finish_reason: 'stop' }] },
    envelope('not JSON'),
    envelope('~~~json {} ~~~'),
    { choices: [{ message: { content: JSON.stringify(clear) }, finish_reason: 'length' }] },
  ]) {
    expect(await review(async () => result)).toBe('unsure')
  }
})

it.each([
  ['structured', '"minor_present":true'],
  ['structured', '"confidence":0'],
  ['structured', '"public_figure":null'],
  ['fallback', '"intimate_imagery":true'],
  ['fallback', String.raw`"sexual_or_nud\u0069ty":true`],
])('rejects a repeated decision field in the %s response (%s)', async (mode, member) => {
  const content = `{${member},${JSON.stringify(clear).slice(1)}`
  const run = vi.fn<RunVisionModel>().mockResolvedValue(envelope(content))
  if (mode === 'fallback') run.mockRejectedValueOnce(new Error('Unsupported json_schema'))
  expect(await review(run)).toBe('unsure')
  expect(run).toHaveBeenCalledTimes(mode === 'fallback' ? 2 : 1)
})

it('accepts a unique JSON-escaped field name', async () => {
  const content = JSON.stringify(clear).replace('minor_present', String.raw`minor_pre\u0073ent`)
  expect(await review(async () => envelope(content))).toBe('approved')
})

it.each([
  ['response_format of type json_schema is not supported', JSON.stringify(clear), 'approved'],
  ["unexpected keyword argument 'enable_thinking'", 'not JSON', 'unsure'],
  ['unsupported parameter: chat_template_kwargs', JSON.stringify({ ...clear, extra: 0 }), 'unsure'],
])(
  'retries a rejected option once and strictly checks the fallback (%s)',
  async (message, output, expected) => {
    const run = vi
      .fn<RunVisionModel>()
      .mockRejectedValueOnce(new Error(message))
      .mockResolvedValue(envelope(output))
    expect(await review(run)).toBe(expected)
    expect(run).toHaveBeenCalledTimes(2)
    const first = run.mock.calls[0]
    if (!first) throw new Error('Expected a structured review request')
    const [model, { response_format, chat_template_kwargs, ...input }, signal] = first
    expect(response_format).toMatchObject({
      type: 'json_schema',
      json_schema: {
        strict: true,
        schema: {
          required: expect.arrayContaining(Object.keys(clear)),
          additionalProperties: false,
          properties: Object.fromEntries(
            fixtureOrder.map((field) => [field, { type: ['boolean', 'null'] }]),
          ),
        },
      },
    })
    expect(input.messages).toContainEqual({ role: 'system', content: fixturePrompt })
    expect(chat_template_kwargs).toEqual({ enable_thinking: false })
    expect(run.mock.calls[1]).toEqual([model, input, signal])
  },
)

it('does not retry unrelated failures or make a third attempt', async () => {
  for (const message of [
    'rate limit exceeded',
    'invalid json_schema',
    'unsupported parameter: stream',
  ]) {
    const run = vi.fn<RunVisionModel>().mockRejectedValue(new Error(message))
    expect(await review(run)).toBe('unavailable')
    expect(run).toHaveBeenCalledTimes(1)
  }
  const run = vi.fn<RunVisionModel>().mockRejectedValue(new Error('Unsupported json_schema'))
  expect(await review(run)).toBe('unavailable')
  expect(run).toHaveBeenCalledTimes(2)
})

it('keeps echoed provider errors and responses out of review logs and results', async () => {
  const output = vi.fn()
  vi.stubGlobal('console', {
    ...console,
    log: output,
    warn: output,
    error: output,
    info: output,
    debug: output,
  })
  const run = vi
    .fn<RunVisionModel>()
    .mockRejectedValueOnce(new Error(`Unsupported json_schema: ${fixturePrompt}`))
    .mockRejectedValueOnce(new Error(fixturePrompt))
    .mockResolvedValueOnce(envelope(fixturePrompt))
  expect(await review(run)).toBe('unavailable')
  expect(await review(run)).toBe('unsure')
  expect(output).not.toHaveBeenCalled()
})

it.each([undefined, '', '  \n\t'])(
  'skips the model when the prompt is absent or blank',
  async (prompt) => {
    const run = vi.fn<RunVisionModel>()
    expect(await reviewImage({ ...reviewOptions, MODERATION_PROMPT: prompt, run })).toBe(
      'unavailable',
    )
    expect(run).not.toHaveBeenCalled()
  },
)

it('aborts both attempts at the original eight-second deadline', async () => {
  vi.useFakeTimers()
  const run = vi
    .fn<RunVisionModel>()
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Unsupported json_schema')), 7000),
        ),
    )
    .mockImplementation(() => new Promise(() => {}))
  const verdict = review(run)
  await vi.advanceTimersByTimeAsync(7000)
  expect(run).toHaveBeenCalledTimes(2)
  expect(run.mock.calls[1]?.[2].aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(await verdict).toBe('unavailable')
  expect(run.mock.calls[1]?.[2].aborted).toBe(true)
})

it('admits only reviewed, ready and visible uploaded images for generation', () => {
  const approved = {
    purpose: 'upload',
    mime: 'image/jpeg',
    reviewStatus: 'approved',
    status: 'ready',
    deletedAt: null,
  } as const
  expect(() => assertMemeInputReviewed(approved)).not.toThrow()
  for (const change of [
    { reviewStatus: null },
    { purpose: 'ai_output' as const },
    { deletedAt: new Date() },
    { mime: 'video/mp4' },
    { status: 'pending' as const },
  ]) {
    expect(() => assertMemeInputReviewed({ ...approved, ...change })).toThrow(
      expect.objectContaining({ code: 'UPLOAD_NOT_REVIEWED', status: 409 }),
    )
  }
  expect(blockedUpload('unsure').toJSON()).toMatchObject({
    error: {
      code: 'UPLOAD_BLOCKED',
      details: { reason: 'unsure' },
      message: expect.stringContaining('/report'),
    },
  })
})

it('checks stored bytes and simulates review only in explicitly allowed builds', async () => {
  const { reviewUpload } = await import('../src/moderation.ts')
  const read = vi.fn<NonNullable<import('../src/storage.ts').Storage['read']>>(async () => ({
    body: new Blob([new Uint8Array([255, 216, 255])]).stream(),
    size: 3,
    etag: '"same"',
  }))
  const storage = { read } as unknown as import('../src/storage.ts').Storage
  const row = { r2Key: 'fixture', mime: 'image/jpeg', size: 3 } as import('@memewhirl/db').File
  const db = {} as import('@memewhirl/db').Database
  const run = vi.fn()
  const options = {
    MEDIA_MOCK: 'enabled',
    MODERATION_PROMPT: fixturePrompt,
    MODERATION_CONFIG: fixtureConfig,
    run,
  }
  vi.stubGlobal('__DEPLOY_ENV__', 'staging')
  for (const raw of [undefined, ' ', '{}']) {
    for (const prompt of [undefined, fixturePrompt]) {
      expect(
        await reviewUpload(db, storage, row, 'cartoon.jpg', {
          ...options,
          MODERATION_CONFIG: raw,
          MODERATION_PROMPT: prompt,
        }),
      ).toBe('unsure')
    }
  }
  for (const prompt of [undefined, '   ']) {
    expect(
      await reviewUpload(db, storage, row, 'ordinary-adult.jpg', {
        ...options,
        MODERATION_PROMPT: prompt,
      }),
    ).toBe('unavailable')
  }
  expect(read).not.toHaveBeenCalled()
  for (const [marker, reason] of Object.entries({
    'public-figure': 'public_figure',
    minor: 'minor',
    adult: 'adult',
    intimate: 'intimate',
    unsure: 'unsure',
    unavailable: 'unavailable',
  })) {
    expect(await reviewUpload(db, storage, row, `input-mock-block-${marker}.jpg`, options)).toBe(
      reason,
    )
  }
  expect(
    await reviewUpload(db, storage, row, 'mock-block-adult-mock-block-minor.jpg', options),
  ).toBe('unsure')
  expect(await reviewUpload(db, storage, row, 'ordinary-adult.jpg', options)).toBe('approved')
  expect(await reviewUpload(db, storage, row, 'cartoon.jpg', options)).toBe('approved')
  expect(
    await reviewUpload(db, storage, { ...row, mime: 'image/png' }, 'cartoon.png', options),
  ).toBe('unsure')

  const runtimeOptions = {
    MEDIA_MOCK: 'enabled',
    MODERATION_PROMPT: fixturePrompt,
    MODERATION_CONFIG: fixtureConfig,
    SENTRY_ENVIRONMENT: 'staging',
  }
  expect(
    await reviewUpload(db, storage, row, 'ordinary-adult.jpg', {
      run,
      MODERATION_CONFIG: fixtureConfig,
      MODERATION_PROMPT: fixturePrompt,
    }),
  ).toBe('unavailable')
  for (const buildEnv of [undefined, '', 'unknown', 'production']) {
    vi.stubGlobal('__DEPLOY_ENV__', buildEnv)
    expect(await reviewUpload(db, storage, row, 'cartoon.jpg', runtimeOptions)).toBe('unavailable')
  }
  expect(
    await reviewUpload(db, storage, { ...row, size: 100 * 1024 * 1024 }, 'cartoon.jpg', options),
  ).toBe('unavailable')
  expect(run).not.toHaveBeenCalled()
  expect(read.mock.calls.every((call) => call.length === 2)).toBe(true)
})
