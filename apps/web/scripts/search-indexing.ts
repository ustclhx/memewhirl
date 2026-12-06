import { readFileSync } from 'node:fs'
import { parseJsonc } from '../../../scripts/production/check-wrangler-envs.mjs'

/**
 * 构建时读取所选 Wrangler 环境的 `SEARCH_INDEXING` 变量（apps/web/wrangler.jsonc，env.<CLOUDFLARE_ENV>.vars）。
 * 构建产物里只写死这一个值：动态页面、预渲染页面、robots.txt 与静态资源响应头（_headers）都读它，
 * 改开关要改 wrangler.jsonc 再发布（发布会重新构建），不会出现页面和响应头不一致。
 */
export function buildSearchIndexing(
  deployEnv: string | undefined = process.env.CLOUDFLARE_ENV,
  config: string = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'),
): string {
  if (!deployEnv) return ''
  const parsed = parseJsonc(config) as { env?: Record<string, { vars?: Record<string, unknown> }> }
  const value = parsed.env?.[deployEnv]?.vars?.SEARCH_INDEXING
  return typeof value === 'string' ? value : ''
}
