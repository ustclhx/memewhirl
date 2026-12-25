import { readFileSync } from 'node:fs'
import { NOINDEX_VALUE } from '../src/features/seo/indexing.ts'
import { STATIC_FILES } from '../src/server/static-files.ts'

/** 模板的缓存规则（public/_headers）：构建产物只能有一份 _headers，这里在它之上叠加收录规则后整体输出 */
function baseHeaders(): string {
  return readFileSync(new URL('../public/_headers', import.meta.url), 'utf8')
}

/**
 * 登记的静态文件（src/server/static-files.ts）存在时不经 Worker，由静态层按 _headers 加头；缺失的 404 由 Worker 加头。
 * 允许收录时原样使用 public/_headers（分享图和字体已带 noindex）；
 * 整站不收录时所有登记的路径都带 `X-Robots-Tag: noindex, nofollow`，缓存头不变。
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
    if (STATIC_FILES.includes(path) && !tagged) out.push(`  X-Robots-Tag: ${NOINDEX_VALUE}`)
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
  const missing = STATIC_FILES.filter((p) => !seen.has(p))
  const text = out.join('\n').replace(/\n*$/, '\n')
  return text + missing.map((p) => `\n${p}\n  X-Robots-Tag: ${NOINDEX_VALUE}\n`).join('')
}
