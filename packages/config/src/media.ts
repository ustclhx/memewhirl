export const MEDIA_MAX_FILE_BYTES = 100 * 1024 * 1024
export const MEDIA_OUTPUT_MIME_TYPES = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  video: ['video/mp4', 'video/webm'],
} as const

import { buildDeployEnv, isProductionBuild } from './deploy-env.ts'
import type { TemplateConfig } from './template.ts'

export const MEDIA_PROVIDER_IDS = ['fal', 'workers-ai', 'kie', 'replicate', 'yir', 'mock'] as const
export type MediaProviderId = (typeof MEDIA_PROVIDER_IDS)[number]
/** 省略 providers 时的默认列表：kie 有条款风险、Replicate 作为备用渠道、yir 是聚合转售渠道，都须在 template.config.ts 显式启用。 */
export const DEFAULT_MEDIA_PROVIDER_IDS: readonly MediaProviderId[] = ['fal', 'workers-ai']
export type MediaPluginConfig = { readonly providers?: readonly MediaProviderId[] }

/** 未启用插件时无媒体服务商；启用且省略配置时沿用模板默认列表。 */
export function getMediaProviders(
  config: Pick<TemplateConfig, 'plugins'>,
): readonly MediaProviderId[] {
  return config.plugins.media ? (config.plugins.media.providers ?? DEFAULT_MEDIA_PROVIDER_IDS) : []
}

export interface MediaMockEnv {
  readonly MEDIA_MOCK?: string | undefined
}

export function isMediaMockEnabled(env: MediaMockEnv, deployEnv = buildDeployEnv()): boolean {
  return (
    !isProductionBuild(deployEnv) &&
    env.MEDIA_MOCK === 'enabled' &&
    (deployEnv === 'development' || deployEnv === 'staging' || deployEnv === 'smoke')
  )
}

/** 预发只可使用测试模型，漏配模拟开关时也不能把上传图片交给真实服务商。 */
export function requiresMockMemeMedia(env: MediaMockEnv, deployEnv = buildDeployEnv()): boolean {
  return deployEnv === 'staging' || isMediaMockEnabled(env, deployEnv)
}

// 当前版本必须由 Web 和任务执行端共同核验，更新条款时保留历史确认记录。
export const MEME_TERMS_VERSION = 'v2'

/** 真人照只收本人的梗（梗配置 photo: 'self'）：同一张图片在 MEME_TERMS_VERSION 之外另记一条「本人照，或原创卡通、手绘」的同意 */
export const MEME_SELF_PHOTO_VERSION = 'v2-self'
