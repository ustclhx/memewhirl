import { readFileSync } from 'node:fs'
import { NOINDEX_VALUE } from '../src/features/seo/indexing.ts'

/**
 * wrangler.jsonc 里 `assets.run_worker_first` 排除（不经 Worker、由 Asset Worker 直接返回，含其 404）的路径。
 * 整站不收录时这些路径都要由 _headers 带上 noindex；static-headers.test.ts 核对它和 wrangler.jsonc 一致。
 */
export const STATIC_BYPASS_PATHS = ['/assets/*', '/og/*', '/fonts/share-card/*', '/e2e/*'] as const

/** 模板的缓存规则（public/_headers）：构建产物只能有一份 _headers，这里在它之上叠加收录规则后整体输出 */
function baseHeaders(): string {
  return readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
}

/**
 * 构建静态资源不经 Worker，由 Asset Worker 按 _headers 加头。
 * 允许收录时原样使用 public/_headers（分享图和字体已带 noindex）；
 * 整站不收录时所有绕过 Worker 的路径都带 `X-Robots-Tag: noindex, nofollow`，缓存头不变。
 */
export function staticHeaders(indexing: boolean): string {
  const base = baseHeaders()
  if (indexing) return base
  const lines = base.split('\n')
  const out: string[] = []
  const seen = new Set<string>()
  let path = ''
  let tagged = false
  const closeBlock = () => {
    if (STATIC_BYPASS_PATHS.includes(path as (typeof STATIC_BYPASS_PATHS)[number]) && !tagged)
      out.push(`  X-Robots-Tag: ${NOINDEX_VALUE}`)
  }
  for (const line of lines) {
    if (/^[^\s#]/.test(line)) {
      closeBlock()
      path = line.trim()
      seen.add(path)
      tagged = false
      out.push(line)
    } else if (/^\s+X-Robots-Tag:/i.test(line)) {
      tagged = true
      out.push(`  X-Robots-Tag: ${NOINDEX_VALUE}`)
    } else if (line.trim() === '' && path) {
      closeBlock()
      path = ''
      out.push(line)
    } else out.push(line)
  }
  closeBlock()
  const missing = STATIC_BYPASS_PATHS.filter((p) => !seen.has(p))
  const text = out.join('\n').replace(/\n*$/, '\n')
  return (
    text + missing.map((p) => `\n${p}\n  X-Robots-Tag: ${NOINDEX_VALUE}\n`).join('')
  )
}
