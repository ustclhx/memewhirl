import { readFileSync } from 'node:fs'
import { parseJsonc } from '../../../scripts/production/check-wrangler-envs.mjs'

/**
 * 构建时读取所选 Wrangler 环境的一个变量（apps/web/wrangler.jsonc，env.<CLOUDFLARE_ENV>.vars）。
 * 部署开关（整站收录 SEARCH_INDEXING、真实生成 MEME_GENERATION）都经它取值，再由 vite.config.ts 的 define 写死进构建产物：
 * 动态页面、预渲染页面与服务器读到同一个值，改开关要改 wrangler.jsonc 再发布（发布会重新构建），不会出现页面和服务器不一致。
 * 未选环境（本地开发、未带 CLOUDFLARE_ENV 的构建）、该环境未设置或不是字符串时返回空串。
 */
export function buildWranglerVar(
  name: string,
  deployEnv: string | undefined = process.env.CLOUDFLARE_ENV,
  config: string = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'),
): string {
  if (!deployEnv) return ''
  const parsed = parseJsonc(config) as { env?: Record<string, { vars?: Record<string, unknown> }> }
  const value = parsed.env?.[deployEnv]?.vars?.[name]
  return typeof value === 'string' ? value : ''
}
