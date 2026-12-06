import { AppError } from '@memewhirl/shared'
import type { SyncMediaProvider } from './provider.ts'

export type ReadMockVideo = () => Promise<ReadableStream<Uint8Array>>

/** 字节和原始文件名都不进入工作流快照。与同步模型共用转存、结算及失败退分。 */
export function createMockMediaProvider(readVideo?: ReadMockVideo): SyncMediaProvider {
  return {
    id: 'mock',
    capabilities: { synchronous: true, idempotentSubmit: true },
    async run() {
      if (!readVideo) throw new AppError('MODEL_UNAVAILABLE', 'Mock video source is unavailable')
      return { outputs: [{ mime: 'video/mp4', body: await readVideo() }] }
    },
  }
}
