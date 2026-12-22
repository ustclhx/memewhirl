import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { faqData } from '../seo/structured-data.ts'
import { daysSince } from './calculate.ts'
import { fiveSecondAnswer, klingCostFaq } from './faq.ts'
import { klingCostHead } from './head.ts'
import { KLING_WEB, RATES, type RateRow } from './rates.ts'
import { KLING_COST_BREADCRUMB, KLING_COST_TITLE } from './seo.ts'
import { Calculator } from './ui/calculator.tsx'
import { Compare } from './ui/compare.tsx'
import { KlingCostPage } from './ui/page.tsx'

// 守卫（openspec add-kling-cost-page design D1、D3、D4）：不暗示授权或保证、费率按时复核、输入不离开页面

const here = fileURLToPath(new URL('.', import.meta.url))
const app = join(here, '../../..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

/** 只放行完整的独立声明句，不按词放行 */
const ALLOWED_SENTENCES = [
  "MemeWhirl is independent and isn't affiliated with or endorsed by Kling AI.",
]
/** 中间隔几个词、换语序都算同一种说法；不跨句 */
const BANNED = new RegExp(
  [
    /\b(?:un)?official(?:ly)?\b/,
    /\bauthori[sz]ed\b/,
    /\bpartner(?:s|ed|ship)?\b/,
    /\bendorsed\b/,
    /\bunlimited,? (?:\w+ ){0,2}free\b/,
    /\bfree,? (?:\w+ ){0,2}unlimited\b/,
    /\bguarant\w+\b[^.!?]*?\b(?:lowest|cheapest|best)\b/,
    /\b(?:lowest|cheapest|best)\b[^.!?]*?\bguarant\w+/,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
  'gi',
)

/** 全角、弯引号、各种连字符与分隔符、连续空白都归一，换个写法也拦得住 */
const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\u2060]/g, '')
    .replace(/[’ʼ]/g, "'")
    .replace(/[\p{Pd}\u2212_/·•+]/gu, ' ')
    .replace(/\s+/g, ' ')

function bannedHits(fields: Readonly<Record<string, string>>): string[] {
  return Object.entries(fields).flatMap(([field, value]) => {
    let text = normalize(value)
    for (const sentence of ALLOWED_SENTENCES) text = text.replaceAll(normalize(sentence), '')
    return (text.match(BANNED) ?? []).map((word) => `${field}: ${word}`)
  })
}

/** 访客看到或搜索引擎读到的文字 */
function renderedFields(): Record<string, string> {
  const fields: Record<string, string> = {}
  const messages = JSON.parse(readFileSync(join(app, 'messages/en/kling-cost.json'), 'utf8'))
  for (const [key, value] of Object.entries(messages))
    if (typeof value === 'string' && key !== '$schema') fields[`messages.${key}`] = value
  const head = klingCostHead('en', 'https://example.com')
  head.meta.forEach((meta, index) => {
    fields[`head.meta[${index}]`] = String('title' in meta ? meta.title : meta.content)
  })
  head.scripts.forEach((script, index) => {
    fields[`head.jsonld[${index}]`] = script.children
  })
  fields['body.jsonld.faq'] = JSON.stringify(faqData(klingCostFaq()))
  return fields
}

function render(node: React.ReactNode) {
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  return renderToString(<RouterContextProvider router={router}>{node}</RouterContextProvider>)
}

const without = (platform: RateRow['platform']): RateRow[] =>
  RATES.map((row) => (row.platform === platform ? { ...row, rate: null } : row))

describe('Kling 成本页守卫', () => {
  it('文案、元数据与结构化数据不暗示官方、授权或保证', () => {
    expect(
      bannedHits(renderedFields()),
      '改成只陈述事实的说法；独立声明要放行时把完整句加进 ALLOWED_SENTENCES',
    ).toEqual([])
  })

  it('用词检查按完整句放行：声明以外的同一个词仍拦住', () => {
    expect(bannedHits({ a: 'The Official Kling guide' })).toEqual(['a: Official'])
    expect(bannedHits({ b: 'Endorsed by Kling AI.' })).toEqual(['b: Endorsed'])
    expect(bannedHits({ c: 'Unlimited  free videos, guaranteed lowest price' })).toHaveLength(2)
    expect(bannedHits({ d: ALLOWED_SENTENCES.join(' ') })).toEqual([])
    for (const text of [
      'Unlimited-free videos',
      'Unlimited\u2011free videos',
      'Free, unlimited Kling clips',
      'Unlimited Kling videos free',
      'We guarantee the lowest price.',
      'The lowest price is guaranteed',
      'Lowest-price guarantee',
      'Guaranteeing you the cheapest clip',
      'An un-official guide',
    ])
      expect(bannedHits({ e: text }), text).toHaveLength(1)
    // 两句话各说各的不算
    expect(bannedHits({ f: 'Results are not guaranteed. Pick the lowest rate.' })).toEqual([])
  })

  it('每行费率有正整数费率或 null、来源、可解析的核对日，限时价带时区', () => {
    for (const row of RATES) {
      const name = `${row.platform} ${row.mode} ${row.resolution}`
      if (row.rate !== null) {
        expect(Number.isSafeInteger(row.rate), name).toBe(true)
        expect(row.rate, `${name} 查不到就写 null，不写 0`).toBeGreaterThan(0)
      }
      expect(row.sourceUrl, name).toMatch(/^https:\/\//)
      expect(row.checkedAt, name).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      if (row.promo) expect(row.promo.endsAt, name).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/)
    }
  })

  it('核对日不超过 30 天', () => {
    const old = [...RATES, { platform: 'kling-web', ...KLING_WEB }].filter((row) => {
      const days = daysSince(row.checkedAt, Date.now())
      // 核对日按当地日期填写，允许比 UTC 早到一天
      return !(days >= -1 && days <= 30)
    })
    expect(
      old.map((row) => `${row.platform} ${row.checkedAt} ${row.sourceUrl}`),
      '打开来源重新核价，更新 rates.ts 的 rate 与 checkedAt，再更新 seo.ts 的 KLING_COST_UPDATED',
    ).toEqual([])
  })

  it('不发网络请求、不写存储与地址、不接统计', () => {
    const banned =
      /\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|createServerFn|localStorage|sessionStorage|indexedDB|document\.cookie|pushState|replaceState|useNavigate|gtag|dataLayer|clarity\()/
    const hits = files(here)
      .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
      .filter((path) => banned.test(readFileSync(path, 'utf8')))
    expect(hits, '访客输入只留在组件状态里').toEqual([])
  })

  it('标题与面包屑的纯数据和消息同一份文字；没有 Product、Offer 与评分', () => {
    expect(KLING_COST_TITLE).toBe(m.kling_cost_meta_title())
    expect(KLING_COST_BREADCRUMB).toBe(m.kling_cost_breadcrumb())
    const description = m.kling_cost_meta_description()
    expect(description.length).toBeGreaterThanOrEqual(120)
    expect(description.length).toBeLessThanOrEqual(155)
    const html = render(<KlingCostPage />)
    const data = Object.values(renderedFields()).join('\n') + html
    expect(data).not.toMatch(/"@type":\s*"(?:Product|Offer|AggregateOffer|AggregateRating|Review)"/)
  })
})

describe('Kling 成本页静态输出', () => {
  it('只有一个 h1、三个锚点、可见问答；外链都是 nofollow noopener 且不带参数', () => {
    const html = render(<KlingCostPage />)
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1)
    for (const id of ['free', 'calculator', 'compare']) expect(html).toContain(`id="${id}"`)
    expect(html.match(/<details/g)).toHaveLength(klingCostFaq().length)
    const links = html.match(/<a [^>]*href="https?:[^>]*>/g) ?? []
    expect(links.length).toBeGreaterThan(5)
    for (const link of links) {
      expect(link).toContain('rel="nofollow noopener"')
      expect(link.match(/href="([^"]+)"/)?.[1], link).not.toContain('?')
    }
  })

  it('费率未确认：表格写明未确认，依赖它的例句与问答句整句不显示', () => {
    const missing = render(<Compare rates={without('replicate')} />)
    expect(missing).toContain(m.kling_cost_compare_rate_unverified())
    expect(missing).toContain(render(m.kling_cost_row_replicate_unverified()))
    expect(render(<Compare />)).not.toContain(m.kling_cost_compare_rate_unverified())
    expect(fiveSecondAnswer(without('fal'))).toBe(
      fiveSecondAnswer(RATES).slice(
        fiveSecondAnswer(RATES).indexOf(
          m.kling_cost_faq_a4_api({ api_5s_480: '2.10', api_5s_1080: '7.85' }),
        ),
      ),
    )
  })

  it('转换只有限时价：水合前不提供该流程，不声称限时价仍有效', () => {
    const rates = RATES.map((row) =>
      row.platform === 'fal' && row.mode === 'convert'
        ? {
            ...row,
            rate: null,
            promo: { rate: 1500, endsAt: '2099-01-01T00:00:00Z', timeZone: 'UTC' },
          }
        : row,
    )
    const html = render(<Calculator rates={rates} />)
    expect(html).not.toContain(m.kling_cost_calc_mode_upgrade())
    expect(html).toContain(render(m.kling_cost_calc_mode_upgrade_unsupported({ platform: 'fal' })))
  })

  it('所选平台没有可用费率时不显示金额，指向来源', () => {
    const html = render(<Calculator rates={without('fal')} />)
    expect(html).toContain(m.kling_cost_empty_rate({ platform: 'fal' }))
    expect(html).not.toContain(m.kling_cost_result_unit_usd({ value: '' }))
  })
})
