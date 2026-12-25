import { describe, expect, it } from 'vitest'
import { STATIC_FILES } from '../src/server/static-files.ts'
import { staticHeaders } from './static-headers.ts'

// 登记的静态文件由静态层直接返回，不经 Worker 加响应头；整站不收录时靠 _headers 带 noindex。
describe('构建静态资源的 noindex 规则', () => {
  it('整站不收录时每个登记的静态文件在 _headers 里都有 X-Robots-Tag: noindex, nofollow', () => {
    const headers = staticHeaders(false)
    for (const path of STATIC_FILES) {
      const escaped = path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      expect(headers, path).toMatch(
        new RegExp(`^${escaped}\\n(?: {2}[^\\n]+\\n)*? {2}X-Robots-Tag: noindex, nofollow$`, 'm'),
      )
    }
  })
})
