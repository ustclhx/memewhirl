// pvuv.ai 爬虫上报（https://api.pvuv.ai/docs/crawler-sync.md，2026-12-28 核对）。
// 浏览器脚本看不到不执行 JS 的 AI 助手与搜索引擎爬虫；Worker 在响应之后把命中的抓取异步报给 pvuv，
// 由 pvuv 按爬虫官方 IP 段核验。上报失败、超时或未配置令牌都不影响页面响应，也不写日志。
import { pvuvSite, resolvePlausibleSite } from '@memewhirl/config'
import {
  isPvuvAppAreaPath,
  pvuvPrefixEnds,
  pvuvRoute,
  pvuvRouteKeys,
} from '@memewhirl/shared/route-path'
import { templateConfig } from '../../server/template-config.ts'
import { APP_AREA_PREFIXES } from '../i18n/app-area.ts'
import { requestLogPath } from '../seo/indexnow-key.ts'
import { PVUV_TOKEN_PATHS, rewritePvuvPath } from './pvuv-rewrite.ts'

export const PVUV_CRAWLER_HITS_ORIGIN = 'https://api.pvuv.ai'

/** 文档给出的爬虫 UA 列表（忽略大小写） */
const CRAWLERS =
  /chatgpt-user|oai-searchbot|gptbot|perplexity-user|perplexitybot|claude-user|claude-searchbot|claudebot|bingbot|googlebot|applebot|duckduckbot|duckassistbot|yandexbot|meta-externalagent|bytespider/i
/** 有扩展名且不是 .html/.htm/.txt/.xml/.md 的路径是静态资源，不上报 */
const ASSET = /\.(?!(?:html?|txt|xml|md)$)[a-z0-9]{1,8}$/i
/** 上报请求的超时：只占 waitUntil 的后台时间，不影响已返回的页面 */
const TIMEOUT_MS = 3000

export interface CrawlerHit {
  ua: string
  path: string
  ip?: string
  status: number
  asn?: number
  as_org?: string
  ts: number
  id: string
}

interface CfProperties {
  asn?: unknown
  asOrganization?: unknown
}

/** 本次请求需要上报时返回一条 hit，否则返回 null。 */
export function crawlerHit(
  request: Request,
  status: number,
  now: number = Date.now(),
  id: string = crypto.randomUUID(),
): CrawlerHit | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  const ua = request.headers.get('user-agent') ?? ''
  if (!CRAWLERS.test(ua)) return null
  let pathname = new URL(request.url).pathname
  if (pathname.startsWith('/api/') || pathname.startsWith('/_') || ASSET.test(pathname)) return null
  // 爬虫与浏览器共用路由解析和脱敏。应用区、分享卡片图片与畸形编码路径不报（路由段按解码后小写判断）；
  // 分享页等敏感页浏览器端不加载脚本，爬虫能抓到它们，所以只折叠令牌、仍上报
  const locales = templateConfig.i18n.locales
  // 爬虫仍按分享页归类缺类型等地址。只有 /s 会把后续路径整段折叠，可在判断前合并连续斜杠。
  if (
    pathname.includes('//') &&
    pvuvPrefixEnds(pvuvRoute(pathname, locales), pvuvRouteKeys(pathname), '/s', locales).length > 0
  )
    pathname = pathname.replace(/\/{2,}/g, '/')
  if (isPvuvAppAreaPath(pathname, locales, [...APP_AREA_PREFIXES, '/share-card'])) return null
  // IndexNow 密钥文件与请求日志一样只记模板 `/{key}.txt`，不把密钥发给第三方
  const path = rewritePvuvPath(requestLogPath(pathname), {
    tokenPaths: PVUV_TOKEN_PATHS,
    locales,
    appAreaPrefixes: APP_AREA_PREFIXES,
  })
  const hit: CrawlerHit = { ua, path, status, ts: now, id }
  const ip = request.headers.get('cf-connecting-ip')
  if (ip) hit.ip = ip
  const cf = (request as Request & { cf?: CfProperties }).cf
  if (typeof cf?.asn === 'number') hit.asn = cf.asn
  if (typeof cf?.asOrganization === 'string') hit.as_org = cf.asOrganization
  return hit
}

export interface CrawlerReportEnv {
  PVUV_SITE?: string | undefined
  PVUV_SITES?: string | undefined
  PVUV_INGEST_TOKEN?: string | undefined
}

/**
 * 命中时把上报放进 waitUntil；未配置令牌或 site、不是爬虫页面请求时什么都不做。
 * site 与页面统计一致（pvuvSite）：PVUV_SITES 按访问域名选择，未登记的域名用 PVUV_SITE；随 features.analytics 关闭。
 */
export function reportCrawlerHit(
  request: Request,
  status: number,
  analytics: 'plausible' | 'posthog' | false,
  env: CrawlerReportEnv,
  waitUntil: (pending: Promise<unknown>) => void,
  send: typeof fetch = fetch,
): void {
  const token = env.PVUV_INGEST_TOKEN?.trim()
  if (!token) return
  const hit = crawlerHit(request, status)
  if (!hit) return
  const site = crawlerSite(analytics, env, new URL(request.url).hostname)
  if (!site) return
  waitUntil(
    send(`${PVUV_CRAWLER_HITS_ORIGIN}/v1/sites/${encodeURIComponent(site)}/crawler_hits`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ hits: [hit] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
      .then((response) => response.body?.cancel())
      .catch(() => {
        // 吞掉网络错误与超时：上报是附加统计，不打日志避免爬虫高峰刷屏
      }),
  )
}

function crawlerSite(
  analytics: 'plausible' | 'posthog' | false,
  env: CrawlerReportEnv,
  host: string,
): string {
  const configured = pvuvSite(analytics, env)
  return configured ? resolvePlausibleSite(configured.sites, configured.fallback, host) : ''
}
