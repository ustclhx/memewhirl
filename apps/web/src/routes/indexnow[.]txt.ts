import { createFileRoute } from '@tanstack/react-router'
import { indexNowKey, indexNowKeyFile } from '../features/seo/indexnow-key.ts'
import { getWebRuntime } from '../server/runtime.ts'

// 旧的 keyLocation 地址，保留给已提交过的记录；标准地址见 {$key}[.]txt.ts（docs/analytics.md）。
export const Route = createFileRoute('/indexnow.txt')({
  server: {
    handlers: {
      GET: () => {
        const key = indexNowKey(getWebRuntime().config.INDEXNOW_KEY)
        if (!key) return new Response('Not Found', { status: 404 })
        return indexNowKeyFile(key)
      },
    },
  },
})
