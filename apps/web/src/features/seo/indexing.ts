import { buildDeployEnv, isProductionBuild } from '@memewhirl/config'

/**
 * 整站是否允许搜索引擎收录。只有生产构建且 `SEARCH_INDEXING=on` 时允许；
 * 预发、本地与未设置时一律不收录：robots.txt 禁止全站抓取，每个响应带 `X-Robots-Tag: noindex, nofollow`。
 * 生产上线先保持 `off`，正式开放收录时把 wrangler.jsonc 的 production 变量改为 `on` 再发布。
 */
export function searchIndexingAllowed(
  value: string | undefined,
  deployEnv: string = buildDeployEnv(),
): boolean {
  return isProductionBuild(deployEnv) && value?.trim() === 'on'
}

export const NOINDEX_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n'
