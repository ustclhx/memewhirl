import { requireCapability } from '@memewhirl/platform'
import type { WebRuntime } from '../../server/runtime.ts'

export function requireFileStorage(runtime: Pick<WebRuntime, 'files'>) {
  return requireCapability(runtime.files ?? { available: false }, 'files')
}

export function fileReviewOptions(runtime: {
  readonly ai?: WebRuntime['ai']
  readonly config?: Pick<
    WebRuntime['config'],
    'MEDIA_MOCK' | 'MODERATION_PROMPT' | 'MODERATION_CONFIG'
  >
}) {
  const ai = runtime.ai?.available ? runtime.ai.value.workersAi : undefined
  return {
    MODERATION_PROMPT: runtime.config?.MODERATION_PROMPT,
    MODERATION_CONFIG: runtime.config?.MODERATION_CONFIG,
    MEDIA_MOCK: runtime.config?.MEDIA_MOCK,
    run: ai?.available
      ? (model: string, input: Record<string, unknown>, signal: AbortSignal) =>
          ai.value.run(model, input, { signal })
      : undefined,
  }
}
