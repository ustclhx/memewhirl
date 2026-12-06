import { AppError } from '@memewhirl/shared'

export const VIDEO_AUDIO_NOT_SUPPORTED = 'VIDEO_AUDIO_NOT_SUPPORTED'

const audioSwitches = new Set(['generate_audio', 'audio', 'with_audio', 'enable_audio', 'sound'])

export function locksAudioOff(name: string, field: Record<string, unknown>) {
  if (!audioSwitches.has(name) || field.type !== 'boolean') return false
  if (field.enum !== undefined)
    return (
      Array.isArray(field.enum) &&
      field.enum.length === 1 &&
      field.enum[0] === false &&
      (field.default === undefined || field.default === false)
    )
  return field.readOnly === true && field.default === false
}

/** 只列入已知不能关闭原生音轨的常规端点与明确带声档。 */
function isFalAudioVideo(id: string) {
  const family = /(?:^|\/)wan[-/]?v?2\.?[56](?=$|[-/])/.exec(id)
  if (!family) return false
  const variant = id.slice(family.index + family[0].length)
  if (/(?:^|[-/])(?:silent|no-audio|without-audio)(?:$|[-/])/.test(variant)) return false
  return (
    /^(?:-preview)?(?:[-/](?:text-to-video|image-to-video|reference-to-video|t2v|i2v|r2v))?$/.test(
      variant,
    ) || /(?:^|[-/])(?:audio|sound)(?:$|[-/])/.test(variant)
  )
}

function invalidAudioSwitch(name: string) {
  return new AppError(
    VIDEO_AUDIO_NOT_SUPPORTED,
    `Set ${name} to type "boolean". Use enum [false], or set default to false and readOnly to true.`,
  )
}

/** 配置与实际请求都须使用该端点支持的原生开关。 */
export function videoEndpointAudioProblem(
  provider: string,
  modelId: string,
  hasGenerateAudioOff: boolean,
) {
  const id = modelId.trim().toLowerCase()
  if (provider === 'fal' && /^wan\/v2\.6\/(?:image|reference)-to-video\/flash$/.test(id))
    return hasGenerateAudioOff ? undefined : invalidAudioSwitch('generate_audio')
  if ((provider === 'kie' && /^veo/.test(id)) || (provider === 'fal' && isFalAudioVideo(id)))
    return new AppError(
      VIDEO_AUDIO_NOT_SUPPORTED,
      'This model generates audio. Choose a model that can produce silent video.',
    )
}

export function assertSilentVideoModel(model: {
  kind: string
  provider: string
  providerModelId: string
  paramsSchema?: Record<string, unknown> | null | undefined
}) {
  if (model.kind !== 'video') return
  const fields = model.paramsSchema?.properties
  let hasGenerateAudioOff = false
  if (fields && typeof fields === 'object') {
    for (const [name, field] of Object.entries(fields)) {
      if (!audioSwitches.has(name)) continue
      if (!field || typeof field !== 'object' || !locksAudioOff(name, field))
        throw invalidAudioSwitch(name)
      if (name === 'generate_audio') hasGenerateAudioOff = true
    }
  }
  const problem = videoEndpointAudioProblem(
    model.provider.trim().toLowerCase(),
    model.providerModelId,
    hasGenerateAudioOff,
  )
  if (problem) throw problem
}
