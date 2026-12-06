import { createFileRoute, notFound } from '@tanstack/react-router'
import { legacyCreationNotFound } from '@web/features/memes/legacy-creation.ts'

// 保留旧客户端使用的 Server Function 在构建清单中，直接提交也获得相同的 404。
import '../../../../src/web/submit.functions.ts'

export const Route = createFileRoute('/app/$slug/studio/')({
  server: { handlers: { GET: legacyCreationNotFound, HEAD: legacyCreationNotFound } },
  beforeLoad: () => {
    throw notFound()
  },
})
