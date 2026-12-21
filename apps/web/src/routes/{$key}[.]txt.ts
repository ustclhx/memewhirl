import { createFileRoute, notFound } from '@tanstack/react-router'
import { indexNowKey, indexNowKeyFile, isIndexNowKeyPath } from '../features/seo/indexnow-key.ts'
import { getWebRuntime } from '../server/runtime.ts'

// IndexNow 标准密钥文件 /<密钥>.txt（features/seo/indexnow-key.ts）。不是当前密钥的地址交给页面渲染，
// beforeLoad 抛出 notFound，与站点其他不存在的地址得到同一个 404 页面，不泄露密钥是否配置。
export const Route = createFileRoute('/{$key}.txt')({
  beforeLoad: () => {
    throw notFound()
  },
  component: () => null,
  server: {
    handlers: {
      GET: ({ request, next }) => {
        const key = indexNowKey(getWebRuntime().config.INDEXNOW_KEY)
        if (key && isIndexNowKeyPath(new URL(request.url).pathname, key))
          return indexNowKeyFile(key)
        return next()
      },
    },
  },
})
