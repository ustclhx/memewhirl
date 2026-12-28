import { describe, expect, it, vi } from 'vitest'
import { crawlerHit, reportCrawlerHit } from './crawler-hits.ts'

const GPTBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.3; +https://openai.com/gptbot'
const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const KEY = 'fake-indexnow-key-0001'
const env = { PVUV_SITE: 'site_test', PVUV_INGEST_TOKEN: 'ingest-token' }

function request(path: string, ua: string, init: RequestInit = {}) {
  const req = new Request(`https://memewhirl.com${path}`, {
    ...init,
    headers: { 'user-agent': ua, 'cf-connecting-ip': '20.171.1.2' },
  })
  Object.defineProperty(req, 'cf', { value: { asn: 8075, asOrganization: 'Microsoft' } })
  return req
}

function harness(send = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'))) {
  const pending: Promise<unknown>[] = []
  return { send, pending, waitUntil: (p: Promise<unknown>) => pending.push(p) }
}

describe('crawlerHit', () => {
  it('AI 爬虫访问页面、robots/llms/sitemap 时生成上报，字段取自请求与真实状态', () => {
    const hit = crawlerHit(
      request('/pricing?ref=x', GPTBOT),
      404,
      {},
      1_700_000_000_000,
      'abcd1234',
    )
    expect(hit).toEqual({
      ua: GPTBOT,
      path: '/pricing',
      ip: '20.171.1.2',
      status: 404,
      asn: 8075,
      as_org: 'Microsoft',
      ts: 1_700_000_000_000,
      id: 'abcd1234',
    })
    for (const path of [
      '/',
      '/robots.txt',
      '/llms.txt',
      '/sitemap.xml',
      '/about.html',
      '/x.md',
      '/obsession-animation',
      '/zh/pricing/',
      '/indexnow.txt',
    ])
      expect(crawlerHit(request(path, 'ClaudeBot/1.0'), 200)?.path, path).toBe(path)
    expect(crawlerHit(request('/', GPTBOT), 200)?.id).toMatch(/^.{8,64}$/)
  })

  it('普通浏览器、/api/、/_ 开头、静态资源与非 GET/HEAD 不上报', () => {
    expect(crawlerHit(request('/', CHROME), 200)).toBeNull()
    for (const path of ['/api/health', '/_serverFn/x', '/assets/app.js', '/a.css', '/og/x.png'])
      expect(crawlerHit(request(path, GPTBOT), 200)).toBeNull()
    // 缺失、带转义或尾斜杠的静态文件会到 Worker，与静态文件登记（server/static-files.ts）同样判断
    for (const path of [
      '/assets/missing',
      '/%61ssets/missing',
      '/%2561ssets/missing',
      '/og/a%2Epng',
      '/og/a%252Epng',
      '/memes/x',
      '/manifest.webmanifest',
      '/a.css/',
      '/favicon.ico',
      '/%5FserverFn/x',
      '/%255FserverFn/x',
      '//_serverFn/x',
      '/%2561pi/health',
    ])
      expect(crawlerHit(request(path, GPTBOT), 200), path).toBeNull()
    expect(crawlerHit(request('/', GPTBOT, { method: 'POST' }), 200)).toBeNull()
    expect(crawlerHit(request('/', GPTBOT, { method: 'HEAD' }), 200)).not.toBeNull()
  })
})

describe('crawlerHit 路径去敏（与浏览器端上报同一套）', () => {
  const token = 'FakeShare-Token_00000001'
  const pathOf = (path: string) => crawlerHit(request(path, GPTBOT), 200)?.path

  it('分享页令牌折叠，带语言前缀同样折叠', () => {
    expect(pathOf(`/s/sample/${token}`)).toBe('/s/:token')
    expect(pathOf(`/zh/s/sample/${token}`)).toBe('/zh/s/:token')
  })

  it('应用区不上报（含语言前缀、大小写变体）', () => {
    for (const path of ['/app/personal', '/account', '/admin/users/abc', '/zh/app/x', '/App'])
      expect(crawlerHit(request(path, GPTBOT), 200)).toBeNull()
  })

  it('登录页等路径里没有敏感信息的页面照常上报', () => {
    expect(pathOf('/zh/login')).toBe('/zh/login')
  })

  it('编码、带语言前缀与大小写变体的路由段按解码后的路由判断', () => {
    expect(pathOf(`/%73/sample/${token}`)).toBe('/%73/:token')
    expect(pathOf(`/zh/%73/sample/${token}`)).toBe('/zh/%73/:token')
    expect(pathOf(`/ZH/S/Sample/${token}/`)).toBe('/ZH/S/:token')
    for (const path of [
      '/%61pp/fake-space',
      '/%61dmin/users/fake-user',
      `/%61pi/files/shared/${token}`,
      '/ZH/APP/fake-space/',
      '/zh/%41ccount',
      '/%ZZ/x',
    ])
      expect(crawlerHit(request(path, GPTBOT), 200), path).toBeNull()
  })

  it('前导重复斜杠与带语言的空段按路由实际认到的路径处理', () => {
    expect(pathOf(`//s/sample/${token}`)).toBe('/s/:token')
    expect(pathOf(`///s/sample/${token}`)).toBe('/s/:token')
    expect(pathOf(`//zh/s/sample/${token}`)).toBe('/zh/s/:token')
    expect(pathOf(`///%73/sample/${token}`)).toBe('/%73/:token')
    for (const path of ['//app/x', '/zh//app/fake-space/', `//share-card/sample/${token}.png/`])
      expect(crawlerHit(request(path, GPTBOT), 200), path).toBeNull()
  })

  it('分享路由前缀之后一律折叠：缺类型、多余段、令牌错位都不外发', () => {
    expect(pathOf(`/s//${token}`)).toBe('/s/:token')
    expect(pathOf(`/s/sample/${token}/extra`)).toBe('/s/:token')
    expect(pathOf(`/zh/s//${token}`)).toBe('/zh/s/:token')
    expect(pathOf(`//s/${token}`)).toBe('/s/:token')
    expect(pathOf('/s')).toBe('/s')
    // /s 前缀之外的公开页不受影响
    expect(pathOf('/blog/s/sample/article')).toBe('/blog/s/sample/article')
    expect(pathOf('/slides/intro')).toBe('/slides/intro')
    expect(pathOf('/blog/tags/s%2Fsample')).toBe('/blog/tags/s%2Fsample')
  })

  it('标签含编码斜杠的合法博客页照常统计', () => {
    expect(pathOf('/blog/tags/AI%2FML')).toBe('/blog/tags/AI%2FML')
    expect(pathOf('/blog/tags/AI%5CML')).toBe('/blog/tags/AI%5CML')
  })

  it('分享卡片图片入口（含尾斜杠、编码点号）不上报', () => {
    for (const path of [
      `/share-card/sample/${token}.png`,
      `/share-card/sample/${token}.png/`,
      `/share-card/sample/${token}%2Epng`,
      `/zh/share-card/sample/${token}.png/`,
      `/%73hare-card/sample/${token}%2Epng`,
      `/%2573hare-card%2Fsample%2F${token}.png/`,
    ])
      expect(crawlerHit(request(path, GPTBOT), 200), path).toBeNull()
  })

  it('IndexNow 密钥文件只记模板路径，含大小写与多重编码变体', () => {
    for (const path of [
      `/${KEY}.txt`,
      `/${KEY.toUpperCase()}.TXT`,
      `/%66${KEY.slice(1)}.txt`,
      `/%2566${KEY.slice(1)}.txt`,
      `/${KEY}%252Etxt`,
    ])
      expect(crawlerHit(request(path, GPTBOT), 200)?.path, path).toBe('/{key}.txt')
  })

  it('密钥与旧别名 /indexnow.txt 重合时遮住，密钥不同时旧别名照常上报', () => {
    const pathWith = (path: string, key: string) =>
      crawlerHit(request(path, GPTBOT), 200, { INDEXNOW_KEY: key })?.path
    expect(pathWith('/indexnow.txt', 'indexnow')).toBe('/{key}.txt')
    expect(pathWith('/%2569ndexnow.txt', 'indexnow')).toBe('/{key}.txt')
    expect(pathWith('/indexnow.txt', KEY)).toBe('/indexnow.txt')
  })

  it('外发内容不含任何写法的令牌、邮箱与密钥', () => {
    const encode = (text: string) =>
      [...text].map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`).join('')
    const share = [
      (text: string) => `/s/sample/${text}`,
      (text: string) => `/zh/s/sample/${text}/`,
      (text: string) => `//s//${text}`,
      (text: string) => `/share-card/sample/${text}.png`,
      (text: string) => `/app/${text}`,
      (text: string) => `/pricing?token=${text}`,
    ]
    const cases = [
      { secret: token, paths: share },
      { secret: 'jane@example.com', paths: [...share, (text: string) => `/u/${text}/profile`] },
      {
        secret: KEY,
        paths: [(text: string) => `/${text}.txt`, (text: string) => `/zh/${text}.txt/`],
      },
    ]
    for (const { secret, paths } of cases)
      for (const form of [secret, secret.toUpperCase(), encode(secret), encode(encode(secret))])
        for (const path of paths) {
          const url = path(form)
          const hit = crawlerHit(request(url, GPTBOT), 200, { INDEXNOW_KEY: KEY })
          const sent = JSON.stringify(hit).toLowerCase()
          expect(sent, url).not.toContain(secret.toLowerCase())
          expect(sent, url).not.toContain(form.toLowerCase())
        }
  })

  it('含 @ 的路径段被剔除，普通公开页原样', () => {
    expect(pathOf('/u/jane@example.com/profile')).toBe('/u/:token/profile')
    expect(pathOf('/blog/what-does-life-path-number-7-mean')).toBe(
      '/blog/what-does-life-path-number-7-mean',
    )
    expect(pathOf('/pricing')).toBe('/pricing')
  })
})

describe('reportCrawlerHit', () => {
  it('配置令牌时异步 POST 到 pvuv，带 Bearer 令牌与 hits 数组', async () => {
    const { send, pending, waitUntil } = harness()
    reportCrawlerHit(request('/', GPTBOT), 200, 'plausible', env, waitUntil, send as never)
    await Promise.all(pending)
    expect(send).toHaveBeenCalledOnce()
    const [url, init] = send.mock.calls[0] ?? []
    expect(url).toBe('https://api.pvuv.ai/v1/sites/site_test/crawler_hits')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ingest-token')
    const body = JSON.parse(String(init?.body))
    expect(body.hits).toHaveLength(1)
    expect(body.hits[0]).toMatchObject({ path: '/', status: 200, ip: '20.171.1.2' })
  })

  it('多站映射按访问域名选 site', async () => {
    const { send, pending, waitUntil } = harness()
    reportCrawlerHit(
      request('/', GPTBOT),
      200,
      'plausible',
      { ...env, PVUV_SITES: 'memewhirl.com=Other123' },
      waitUntil,
      send as never,
    )
    await Promise.all(pending)
    expect(send.mock.calls[0]?.[0]).toBe('https://api.pvuv.ai/v1/sites/Other123/crawler_hits')
  })

  it('未配置令牌、site 或关闭统计时跳过，不进 waitUntil', () => {
    for (const [analytics, config] of [
      ['plausible', { PVUV_SITE: 'site_test' }],
      ['plausible', { PVUV_SITE: 'site_test', PVUV_INGEST_TOKEN: ' ' }],
      ['plausible', { PVUV_SITE: '', PVUV_INGEST_TOKEN: 'ingest-token' }],
      [false, env],
    ] as const) {
      const { send, pending, waitUntil } = harness()
      reportCrawlerHit(request('/', GPTBOT), 200, analytics, config, waitUntil, send as never)
      expect(pending).toHaveLength(0)
      expect(send).not.toHaveBeenCalled()
    }
  })

  it('上报返回 500、网络错误或超时都被吞掉', async () => {
    for (const send of [
      vi.fn(async () => new Response('boom', { status: 500 })),
      vi.fn(async () => {
        throw new TypeError('network')
      }),
      vi.fn(async () => {
        throw new DOMException('timed out', 'TimeoutError')
      }),
    ]) {
      const { pending, waitUntil } = harness(send as never)
      reportCrawlerHit(request('/', GPTBOT), 200, 'plausible', env, waitUntil, send as never)
      await expect(Promise.all(pending)).resolves.toBeDefined()
    }
  })
  it('计算、发送、调度同步抛错都不外传', () => {
    const boom = () => {
      throw new Error('sync')
    }
    const { send, waitUntil } = harness()
    const report = (req: Request, schedule: (pending: Promise<unknown>) => void, post: unknown) =>
      reportCrawlerHit(req, 200, 'plausible', env, schedule, post as typeof fetch)
    expect(() => report(request('/', GPTBOT), waitUntil, boom)).not.toThrow()
    expect(() => report(request('/', GPTBOT), boom, send)).not.toThrow()
    expect(() => report({ method: 'GET' } as Request, waitUntil, send)).not.toThrow()
  })

  it('端点一直不响应时，请求的信号约三秒终止发送，后台任务正常收尾', async () => {
    let signal: AbortSignal | null | undefined
    const { pending, waitUntil } = harness()
    const send = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        signal = init?.signal
        signal?.addEventListener('abort', () => reject(signal?.reason))
      })
    const started = performance.now()
    reportCrawlerHit(request('/', GPTBOT), 200, 'plausible', env, waitUntil, send as never)
    expect(pending).toHaveLength(1)
    expect(signal?.aborted).toBe(false)
    await expect(Promise.all(pending)).resolves.toBeDefined()
    expect(signal?.reason).toMatchObject({ name: 'TimeoutError' })
    expect(performance.now() - started).toBeGreaterThan(2900)
  }, 10_000)
})
