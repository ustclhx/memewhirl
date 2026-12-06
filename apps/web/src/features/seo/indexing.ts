// 构建时写死的两个值（vite.config.ts 的 define）：部署环境与 wrangler.jsonc 当前环境的 SEARCH_INDEXING。
// 根布局的 head 在浏览器里也会算，这里直接读 define，不引入 @memewhirl/config 整包；
// 部署环境的含义与 @memewhirl/config 的 buildDeployEnv / isProductionBuild 相同（indexing.test.ts 核对）。
declare const __SEARCH_INDEXING__: string | undefined
declare const __DEPLOY_ENV__: string | undefined

function builtDeployEnv(): string {
  return typeof __DEPLOY_ENV__ === 'string' ? __DEPLOY_ENV__ : 'unbuilt'
}

function builtSearchIndexing(): string | undefined {
  return typeof __SEARCH_INDEXING__ === 'string' ? __SEARCH_INDEXING__ : undefined
}

/**
 * 整站是否允许搜索引擎收录。只有生产构建且 `SEARCH_INDEXING=on` 时允许；
 * 预发、本地与未设置时一律不收录：robots.txt 禁止全站抓取，页面带 robots noindex，
 * 每个响应（含构建静态资源）带 `X-Robots-Tag: noindex, nofollow`。
 * 生产上线先保持 `off`，正式开放收录时把 wrangler.jsonc 的 production 变量改为 `on` 再发布。
 */
export function searchIndexingAllowed(
  value: string | undefined = builtSearchIndexing(),
  deployEnv: string = builtDeployEnv(),
): boolean {
  return deployEnv === 'production' && value?.trim() === 'on'
}

export const NOINDEX_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n'
export const NOINDEX_VALUE = 'noindex, nofollow'

/** 整站不收录时 GET/HEAD /robots.txt 的固定响应；允许收录或其他请求返回 null，交给 robots 路由 */
export function noindexRobotsResponse(request: Request): Response | null {
  if (searchIndexingAllowed()) return null
  if (new URL(request.url).pathname !== '/robots.txt') return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  return new Response(request.method === 'HEAD' ? null : NOINDEX_ROBOTS_TXT, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  })
}
