import { mediaAttemptRequest } from '@memewhirl/ai'
import { type AiTask, type Database, file, notFound, scoped } from '@memewhirl/db'
import { AppError } from '@memewhirl/shared'
import type { Storage } from '@memewhirl/storage'

/** 只读后端保存的梗 ID 与本空间上传记录，不采用模型参数里的路径。 */
export async function readMockVideo(db: Database, storage: Storage, task: AiTask) {
  if (task.kind !== 'video' || !task.memeId || !/^[a-z0-9-]+$/.test(task.memeId))
    throw new AppError('MEDIA_INPUT_INVALID', 'Mock videos require a meme task')
  const { fileParams, params } = mediaAttemptRequest(task)
  for (const name of fileParams) {
    const input = await scoped(db, task.workspaceId).findById(file, params[name] as string)
    if (input.reviewStatus === 'blocked' || input.deletedAt || input.status !== 'ready')
      throw notFound()
    if (input.r2Key.endsWith('/mock-fail'))
      throw new AppError('MEDIA_GENERATION_FAILED', 'Mock generation failed')
  }
  const source =
    (await storage.read?.(`mock/${task.memeId}.mp4`)) ?? (await storage.read?.('mock/default.mp4'))
  if (!source) throw new AppError('MEDIA_MOCK_VIDEO_MISSING', 'The example video is unavailable')
  return source.body
}
