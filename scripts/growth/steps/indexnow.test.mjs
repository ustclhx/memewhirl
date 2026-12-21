import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { assertNoSecrets, runProvision } from './cloudflare-dns.fakes.mjs'

const KEY = 'indexnow-key-secret-0003'
const ENDPOINTS = ['api.indexnow.org', 'www.bing.com']

/** 假站点地图与 IndexNow、必应两个提交端点；fail 中的站点提交时两个端点都返回 500，failEndpoint 中的端点总是返回 500。 */
function fakeSites({ fail = [], failEndpoint = [], closed = [] } = {}) {
  const calls = []
  async function fetch(input, init = {}) {
    const url = new URL(input)
    calls.push({ host: url.hostname, method: init.method ?? 'GET', body: init.body })
    if (ENDPOINTS.includes(url.hostname)) {
      const body = JSON.parse(init.body)
      const failed = fail.includes(body.host) || failEndpoint.includes(url.hostname)
      return new Response(null, { status: failed ? 500 : 200 })
    }
    if (url.pathname === '/robots.txt')
      return new Response(
        closed.includes(url.hostname)
          ? 'User-agent: *\nDisallow: /\n'
          : `User-agent: *\nSitemap: https://${url.hostname}/sitemap.xml\n`,
      )
    if (url.pathname === '/sitemap.xml')
      return new Response(
        `<urlset><url><loc>https://${url.hostname}/</loc></url><url><loc>https://${url.hostname}/pricing</loc></url></urlset>`,
      )
    return new Response(null, { status: 404 })
  }
  return { fetch, calls }
}

describe('indexnow 步骤（add-growth-autoprovision 4.5）', () => {
  it('未设置 INDEXNOW_KEY：不适用，不发请求', async () => {
    const sites = fakeSites()
    const result = await runProvision(['--env', 'production', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
    })
    assert.match(result.out, /IndexNow 提交（indexnow）：不适用，未设置环境变量 INDEXNOW_KEY/)
    assert.equal(sites.calls.length, 0)
    assert.equal(result.code, 0)
  })

  it('INDEXNOW_KEY 只有空白：同样不适用，不发请求', async () => {
    const sites = fakeSites()
    const result = await runProvision(['--env', 'production', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: '  \n' },
    })
    assert.match(result.out, /IndexNow 提交（indexnow）：不适用，未设置环境变量 INDEXNOW_KEY/)
    assert.equal(sites.calls.length, 0)
  })

  it('INDEXNOW_KEY 带首尾空白：两个端点收到去掉空白的 key 与 keyLocation', async () => {
    const sites = fakeSites()
    const result = await runProvision(['--env', 'production', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: ` ${KEY}\n` },
      hosts: ['a.com'],
    })
    const posts = sites.calls.filter((call) => ENDPOINTS.includes(call.host))
    assert.equal(posts.length, 2)
    for (const call of posts) {
      const body = JSON.parse(call.body)
      assert.equal(body.key, KEY)
      assert.equal(body.keyLocation, `https://a.com/${KEY}.txt`)
    }
    assertNoSecrets(assert, result, [KEY])
  })

  it('生产未开放收录（robots.txt 禁止全站）：即使有 INDEXNOW_KEY 也不适用、0 次推送', async () => {
    const sites = fakeSites({ closed: ['a.com'] })
    const result = await runProvision(['--env', 'production', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: KEY },
      hosts: ['a.com'],
    })
    assert.match(result.out, /indexnow）：不适用，生产未开放收录/)
    assert.equal(result.code, 0)
    assert.equal(sites.calls.filter((call) => call.method === 'POST').length, 0)
    assertNoSecrets(assert, result, [KEY])
  })

  it('计划模式只列出将提交的站点，不发送', async () => {
    const sites = fakeSites()
    const result = await runProvision(['--env', 'production', '--only', 'indexnow'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: KEY },
      hosts: ['a.com', 'b.com'],
    })
    assert.match(result.out, /indexnow）：待执行，将提交 2 个站点/)
    assert.match(result.out, /向 IndexNow 提交 https:\/\/a\.com /)
    assert.match(result.out, /向 IndexNow 提交 https:\/\/b\.com /)
    // 只读线上 robots.txt 确认已开放收录，不向 IndexNow 发送
    assert.equal(sites.calls.filter((call) => call.method === 'POST').length, 0)
    assertNoSecrets(assert, result, [KEY])
  })

  it('--apply 对每个生产访问域名提交一次；失败只告警，结果仍为 done', async () => {
    const sites = fakeSites({ fail: ['b.com'] })
    const result = await runProvision(['--env', 'production', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: KEY },
      hosts: ['a.com', 'b.com'],
    })
    assert.match(
      result.out,
      /indexnow）：已执行，https:\/\/a\.com 已提交 2 个地址（api\.indexnow\.org 200、www\.bing\.com 200）；告警：https:\/\/b\.com 提交失败（api\.indexnow\.org 500、www\.bing\.com 500）/,
    )
    const posts = sites.calls.filter((call) => ENDPOINTS.includes(call.host))
    assert.deepEqual(
      posts.map((call) => `${call.host} ${JSON.parse(call.body).host}`),
      [
        'api.indexnow.org a.com',
        'www.bing.com a.com',
        'api.indexnow.org b.com',
        'www.bing.com b.com',
      ],
    )
    assert.equal(JSON.parse(posts[0].body).key, KEY)
    assert.equal(result.code, 0)
    assertNoSecrets(assert, result, [KEY])
  })

  it('只有一个端点失败：记为已提交并带上失败端点的状态码', async () => {
    const sites = fakeSites({ failEndpoint: ['www.bing.com'] })
    const result = await runProvision(['--env', 'production', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: KEY },
      hosts: ['a.com'],
    })
    assert.match(
      result.out,
      /indexnow）：已执行，https:\/\/a\.com 已提交 2 个地址（告警：api\.indexnow\.org 200、www\.bing\.com 500）/,
    )
    assert.equal(result.code, 0)
    assertNoSecrets(assert, result, [KEY])
  })

  it('--env staging 时不适用', async () => {
    const sites = fakeSites()
    const result = await runProvision(['--env', 'staging', '--only', 'indexnow', '--apply'], {
      fetch: sites.fetch,
      env: { INDEXNOW_KEY: KEY },
    })
    assert.match(result.out, /indexnow）：不适用/)
    assert.equal(sites.calls.length, 0)
  })
})
