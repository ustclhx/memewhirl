import { NOINDEX_VALUE } from '../src/features/seo/indexing.ts'

/**
 * 构建静态资源（/assets、/og、分享卡片字体）不经 Worker，由 Asset Worker 按 _headers 加头。
 * 整站不收录时三类都带 `X-Robots-Tag: noindex, nofollow`；允许收录时只有分享图和字体保持原来的 noindex。
 */
export function staticHeaders(indexing: boolean): string {
  const robots = indexing ? 'noindex' : NOINDEX_VALUE
  return (
    (indexing ? '' : `/assets/*\n  X-Robots-Tag: ${NOINDEX_VALUE}\n`) +
    `/og/*\n  Cache-Control: public, max-age=86400\n  X-Robots-Tag: ${robots}\n  X-Content-Type-Options: nosniff\n` +
    // 分享卡片字体：文件名不变但内容稳定，长期缓存；不被索引
    `/fonts/share-card/*\n  Cache-Control: public, max-age=31536000, immutable\n  X-Robots-Tag: ${robots}\n  X-Content-Type-Options: nosniff\n`
  )
}
