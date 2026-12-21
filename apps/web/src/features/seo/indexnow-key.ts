/**
 * IndexNow 密钥文件（docs/analytics.md §6）。协议的默认校验地址是站点根目录的 `/<密钥>.txt`，
 * 必应站长平台也只查这个地址；`/indexnow.txt` 保留给旧的 keyLocation。
 */

/** 运行时配置的密钥；未配置或只有空白时为 undefined */
export function indexNowKey(raw: string | undefined): string | undefined {
  return raw?.trim() || undefined
}

/** 密钥文件响应：正文就是密钥，与 /indexnow.txt 相同的类型和缓存头 */
export function indexNowKeyFile(key: string): Response {
  return new Response(key, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  })
}

/**
 * 请求的原始路径是否正好是 `/<密钥>.txt`。按原始路径逐字比较，不解码、不忽略大小写：
 * 编码或大小写变体、带语言前缀的地址都不算，交给站点的 404。
 */
export function isIndexNowKeyPath(pathname: string, key: string): boolean {
  return pathname === `/${key}.txt`
}

/** 有固定路由的 .txt 地址，请求日志照常记录 */
const FIXED_TXT = new Set(['robots', 'llms', 'indexnow'])

/** 先解码再比较，解码失败时用原值；只用于日志脱敏判定，不影响路由的逐字匹配 */
function decodedPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

/**
 * 请求日志与错误上报里的路径：解码并忽略大小写后形如 `/<密钥字符>.txt`（可带语言前缀与尾斜杠）的地址
 * 一律记作路由模板，不把实际文件名（可能就是密钥或它的变体）写进日志；固定 .txt 地址与其他路径原样返回。
 */
export function requestLogPath(pathname: string): string {
  const match = /^(?:\/[^/]+)?\/([A-Za-z0-9-]+)\.txt\/?$/i.exec(decodedPath(pathname))
  return match?.[1] !== undefined && !FIXED_TXT.has(match[1].toLowerCase())
    ? '/{key}.txt'
    : pathname
}

/** 完整地址版：只替换路径部分，协议、域名不变；不是合法地址时原样返回 */
export function requestLogUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const path = requestLogPath(parsed.pathname)
    return path === parsed.pathname ? url : `${parsed.origin}${path}`
  } catch {
    return url
  }
}
