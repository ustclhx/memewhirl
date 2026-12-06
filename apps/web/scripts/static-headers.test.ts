import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseJsonc } from '../../../scripts/production/check-wrangler-envs.mjs'
import { STATIC_BYPASS_PATHS, staticHeaders } from './static-headers.ts'

// run_worker_first 里以 ! 排除的路径由 Asset Worker 直接返回（含 404），不经 Worker 加响应头；
// 新增排除路径时必须同时加进 STATIC_BYPASS_PATHS，否则整站不收录时这些响应会漏掉 noindex。
const wrangler = parseJsonc(
  readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'),
) as {
  assets?: { run_worker_first?: string[] }
}
const bypass = (wrangler.assets?.run_worker_first ?? [])
  .filter((path) => path.startsWith('!'))
  .map((path) => path.slice(1))

describe('构建静态资源的 noindex 规则', () => {
  it('wrangler.jsonc 中所有绕过 Worker 的路径都在 STATIC_BYPASS_PATHS 里', () => {
    expect(bypass.length).toBeGreaterThan(0)
    expect([...STATIC_BYPASS_PATHS].sort()).toEqual([...bypass].sort())
  })

  it('整站不收录时每个绕过路径在 _headers 里都有 X-Robots-Tag: noindex, nofollow', () => {
    const headers = staticHeaders(false)
    for (const path of STATIC_BYPASS_PATHS) {
      const escaped = path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
      expect(headers, path).toMatch(
        new RegExp(`^${escaped}\\n(?: {2}[^\\n]+\\n)*? {2}X-Robots-Tag: noindex, nofollow$`, 'm'),
      )
    }
  })
})
