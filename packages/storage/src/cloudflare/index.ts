import type { Storage } from '../storage.ts'
import { presignDownload, presignUpload, type StorageEnv } from './presign.ts'
import { withR2Retry } from './retry.ts'
import { createCloudflareShareCardObjects } from './share-cards.ts'

export { createCloudflareMediaCopier } from './media.ts'
export * from './presign.ts'

/** 只需删除能力的入口（jobs 清理）使用；与 Storage.delete 同一重试语义。 */
export function createCloudflareObjectDeleter(
  bucket: Pick<R2Bucket, 'delete'>,
): Pick<Storage, 'delete'> {
  return { delete: (key) => withR2Retry('delete', () => bucket.delete(key)) }
}

/** 保留 binding receiver，仅将对象元数据转换为业务需要的字段。 */
export function createCloudflareStorage(env: StorageEnv): Storage {
  return {
    shareCards: createCloudflareShareCardObjects(env.FILES),
    memeQueueActivity: {
      async get(key) {
        const object = await env.FILES.get(`internal/meme-queue/v1/${key}`)
        return object ? object.text() : null
      },
      async put(key, value) {
        const path = `internal/meme-queue/v1/${key}`
        const before = await env.FILES.head(path)
        // 重试固定沿用同一前置条件；失去回包的旧写即使迟到，也无法覆盖下一代。
        const onlyIf = new Headers(
          before ? { 'If-Match': before.httpEtag } : { 'If-None-Match': '*' },
        )
        await withR2Retry('put', async () => {
          if (await env.FILES.put(path, value, { onlyIf })) return
          // 之前的尝试可能已成功，只是响应丢失。
          const current = await env.FILES.get(path)
          if (!current || (await current.text()) !== value)
            throw new Error('Queue activity changed')
        })
      },
    },
    async head(key) {
      const object = await env.FILES.head(key)
      return object ? { size: object.size, mime: object.httpMetadata?.contentType ?? null } : null
    },
    async read(key, range) {
      const object = await env.FILES.get(key, range ? { range } : undefined)
      if (!object) return null
      const returnedRange = object.range
      const length = returnedRange && 'length' in returnedRange ? returnedRange.length : undefined
      return { body: object.body, etag: object.httpEtag, size: length ?? object.size }
    },
    delete: (key) => withR2Retry('delete', () => env.FILES.delete(key)),
    presignUpload: (key, mime) => presignUpload(env, key, mime),
    presignDownload: (key, attachment) => presignDownload(env, key, attachment),
  }
}
