import { NOINDEX_VALUE } from '../src/features/seo/indexing.ts'

/**
 * wrangler.jsonc 里 `assets.run_worker_first` 排除（不经 Worker、由 Asset Worker 直接返回，含其 404）的路径。
 * 整站不收录时这些路径都要由 _headers 带上 noindex；static-headers.test.ts 核对它和 wrangler.jsonc 一致。
 */
export const STATIC_BYPASS_PATHS = ['/assets/*', '/og/*', '/fonts/share-card/*', '/e2e/*'] as const

/**
 * 构建静态资源不经 Worker，由 Asset Worker 按 _headers 加头。
 * 整站不收录时所有绕过 Worker 的路径都带 `X-Robots-Tag: noindex, nofollow`；
 * 允许收录时只有分享图和字体保持原来的 noindex。
 */
export function staticHeaders(indexing: boolean): string {
  const robots = indexing ? 'noindex' : NOINDEX_VALUE
  // 分享图和字体有自己的缓存头，下面单独写；其余绕过路径只在不收录时加一条
  const plain = STATIC_BYPASS_PATHS.filter(
    (path) => path !== '/og/*' && path !== '/fonts/share-card/*',
  )
  return (
    (indexing ? '' : plain.map((path) => `${path}\n  X-Robots-Tag: ${NOINDEX_VALUE}\n`).join('')) +
    `/og/*\n  Cache-Control: public, max-age=86400\n  X-Robots-Tag: ${robots}\n  X-Content-Type-Options: nosniff\n` +
    // 分享卡片字体：文件名不变但内容稳定，长期缓存；不被索引
    `/fonts/share-card/*\n  Cache-Control: public, max-age=31536000, immutable\n  X-Robots-Tag: ${robots}\n  X-Content-Type-Options: nosniff\n`
  )
}
