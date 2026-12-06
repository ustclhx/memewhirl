import { requiresMockMemeMedia } from '@memewhirl/config'
import type { AiTask } from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import type { MediaProviderEnv } from './catalog.ts'
import { readMediaTaskInput } from './input.ts'
import type { ReadMockVideo } from './mock.ts'
import type { TaskMediaProvider } from './provider.ts'
import { requireMediaProviderDefinition } from './registry.ts'

export interface MediaRuntimeEnv extends MediaProviderEnv {}

/** 每个任务按提交时的模型快照重建 Provider，查询原始 jobId 不依赖 isolate 内存。 */
export function createTaskMediaProvider(
  env: MediaRuntimeEnv,
  task: Pick<AiTask, 'memeId' | 'provider' | 'input'>,
  enabledProviders?: readonly string[],
  readMockVideo?: ReadMockVideo,
): TaskMediaProvider {
  if (task.memeId && requiresMockMemeMedia(env) && task.provider !== 'mock')
    throw new AppError(
      'MODEL_UNAVAILABLE',
      'Meme generation requires a mock model in this environment',
      { status: 503 },
    )
  return requireMediaProviderDefinition(task.provider, env, enabledProviders).create(env, {
    modelId: readMediaTaskInput(task).providerModelId,
    readMockVideo,
  })
}
