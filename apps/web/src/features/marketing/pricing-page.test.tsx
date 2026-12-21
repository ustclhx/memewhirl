import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultPricingCatalog } from '../../../scripts/pricing-snapshot.ts'
import { m } from '../../paraglide/messages.js'
import { baseLocale, overwriteGetLocale } from '../../paraglide/runtime.js'
import { getQueueCopy } from '../memes/queue-copy.ts'
import {
  groupPricingPlans,
  marketingPlans,
  type PricingPlan,
  packExpiryDays,
  planPrice,
  subscriptionDisplayPrice,
  yearlySavings,
} from './pricing-data.ts'
import { pricingFaqItems } from './pricing-faq.ts'
import {
  PricingFaq,
  PricingGroups,
  PricingGuide,
  PricingHero,
  pricingKind,
} from './pricing-page.tsx'

vi.mock('@tanstack/react-router', () => ({
  useHydrated: () => true,
  Link: ({
    children,
    to,
    search,
    preload: _preload,
    ...props
  }: {
    children: React.ReactNode
    to: string
    search?: { pack: string }
    preload?: boolean
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to} {...props}>
      {children}
    </a>
  ),
}))

beforeEach(() => overwriteGetLocale(() => baseLocale))
afterEach(() => overwriteGetLocale(() => baseLocale))

const packs = marketingPlans(defaultPricingCatalog())
const subscriptions: PricingPlan[] = [
  {
    key: 'pro',
    name: 'Fixture subscription',
    type: 'subscription',
    credits: 1000,
    creditExpiryDays: null,
    maxSeats: 1,
    storageGb: 50,
    features: {
      models: [],
      maxSeats: 1,
      storageGb: 50,
      publicApi: false,
      maxConcurrentTasks: 2,
      priorityQueue: false,
      watermark: false,
    },
    highlighted: true,
    prices: [
      { interval: 'month', amount: 1900, currency: 'USD' },
      { interval: 'year', amount: 19000, currency: 'USD' },
    ],
  },
]
const plans = [...subscriptions, ...packs]
const render = (input: readonly PricingPlan[], interval: 'month' | 'year' = 'month') =>
  renderToStaticMarkup(
    <PricingGroups
      groups={groupPricingPlans(input)}
      paymentsAvailable
      initialInterval={interval}
    />,
  )

describe('定价页订阅与积分包并列（add-ui-design-system 8.7）', () => {
  it('两组并存时同时显示订阅、积分包与只作用于订阅的周期切换', () => {
    const html = render(plans)
    expect(html).toContain(m.pricing_page_subscriptions())
    expect(html).toContain(m.pricing_page_packs())
    expect(html).toContain(`<legend class="sr-only">${m.pricing_page_cycle()}</legend>`)
    expect(html).toContain(m.pricing_page_pack_order())
  })

  it('切换年付只改变订阅价格，积分包价格不变', () => {
    const pro = subscriptions.find((plan) => plan.key === 'pro')
    const pack = packs[0]
    if (!pro || !pack) throw new Error('示例目录缺少订阅或积分包')
    expect(planPrice(pro, 'month')?.amount).toBe(1900)
    expect(planPrice(pro, 'year')?.amount).toBe(19000)
    expect(planPrice(pack, 'month')).toEqual(planPrice(pack, 'year'))
    const monthly = render(plans, 'month')
    const yearly = render(plans, 'year')
    expect(monthly).toContain('$19<')
    expect(yearly).toContain('$190<')
    expect(yearly).not.toContain('$19<')
    expect(monthly).toContain('$4.99<')
    expect(yearly).toContain('$4.99<')
  })

  it.each([
    [
      'has_valid_payment',
      /buy any credit pack.*fully refunded or charged.back/i,
      /made with purchased credits/i,
    ],
    [
      'no_purchased_credits_in_hold',
      /made with purchased credits.*skip the free line/i,
      /buy any credit pack|does not affect your queue priority/i,
    ],
  ] as const)(
    '常见问题说明当前的优先排队条件（%s），首屏只说明一次性购买',
    (freeLaneRule, description, obsolete) => {
      const hero = renderToStaticMarkup(<PricingHero kind="packs" />)
      const faq = renderToStaticMarkup(<PricingFaq freeLaneRule={freeLaneRule} />)
      expect(hero).toContain(m.pricing_page_subtitle_packs())
      expect(hero).not.toMatch(description)
      expect(faq).toMatch(description)
      expect(faq).not.toMatch(obsolete)
    },
  )

  it.each([null, undefined])(
    '排队规则未确认（%s）时常见问题不列排队这一问，不出现任何具体排队条件',
    (freeLaneRule) => {
      const faq = renderToStaticMarkup(<PricingFaq freeLaneRule={freeLaneRule} />)
      expect(faq).not.toContain(m.pricing_page_faq_1_q())
      for (const rule of ['has_valid_payment', 'no_purchased_credits_in_hold'] as const)
        expect(faq).not.toContain(getQueueCopy(rule))
      expect(faq).toContain(m.pricing_page_faq_3_q())
    },
  )

  it('价格区之后的说明：排队条件只在规则确认后写，常见问题与 FAQPage 同源', () => {
    // 按 React 的转义比较（文案里有撇号）
    const escaped = (text: string) => renderToStaticMarkup(<p>{text}</p>).slice(3, -4)
    for (const rule of ['has_valid_payment', 'no_purchased_credits_in_hold'] as const) {
      expect(renderToStaticMarkup(<PricingGuide freeLaneRule={rule} />)).toContain(
        escaped(getQueueCopy(rule)),
      )
      const unconfirmed = renderToStaticMarkup(<PricingGuide freeLaneRule={null} />)
      expect(unconfirmed).not.toContain(escaped(getQueueCopy(rule)))
      expect(unconfirmed).toContain(escaped(m.pricing_page_lines_paid()))
    }
    for (const rule of ['has_valid_payment', null] as const) {
      const faq = renderToStaticMarkup(<PricingFaq freeLaneRule={rule} />)
      const items = pricingFaqItems(rule)
      expect(faq.match(/<details/g)).toHaveLength(items.length)
      for (const item of items) expect(faq).toContain(escaped(item.a))
    }
  })

  it('三个购买入口分别带上所选积分包', () => {
    const html = render(packs)
    for (const [count, videos] of [
      [100, 12],
      [300, 37],
      [750, 93],
    ] as const) {
      expect(html).toMatch(
        new RegExp(`<a href="/app\\?pack=credits_${count}"[^>]*aria-label="Buy ${count} credits"`),
      )
      expect(html).toContain(m.billing_page_pack_videos({ count: videos }))
      expect(html.match(new RegExp(`>${count} credits<`, 'g'))).toHaveLength(1)
    }
  })

  it('只有积分包时以首屏为标题，不再重复显示积分包分节标题', () => {
    const html = render(packs)
    expect(html).not.toContain(m.pricing_page_subtitle_packs())
    expect(html).toContain('$12.99<')
    expect(html).toContain('$29.99<')
    expect(html).not.toContain(m.pricing_page_packs())
    expect(html).not.toContain(m.pricing_page_subscriptions())
    expect(html).not.toContain(m.pricing_page_cycle())
    expect(html).not.toContain('<fieldset')
    expect(html).not.toContain('aria-pressed')
    expect(html).not.toContain(m.pricing_page_pack_order())
  })

  it('只有订阅时保持订阅组与周期切换，不显示积分包组', () => {
    const html = render(subscriptions)
    expect(html).toContain(m.pricing_page_cycle())
    expect(html).not.toContain(m.pricing_page_packs())
  })

  it('首屏标题随套餐分组变化', () => {
    const hero = (input: readonly PricingPlan[]) =>
      renderToStaticMarkup(<PricingHero kind={pricingKind(groupPricingPlans(input))} />)
    expect(hero(plans)).toContain(m.pricing_page_title())
    expect(hero(subscriptions)).toContain(m.pricing_page_title_subscriptions())
    expect(hero(packs)).toContain(m.pricing_page_title_packs())
    expect(hero(packs)).not.toContain('>Pricing<')
  })

  it('没有任何套餐时显示空状态；支付不可用时给出说明', () => {
    expect(render([])).toContain(m.pricing_page_empty_title())
    const html = renderToStaticMarkup(
      <PricingGroups groups={groupPricingPlans(plans)} paymentsAvailable={false} />,
    )
    expect(html).toContain(m.pricing_page_payments_unavailable())
  })

  it('推荐套餐有徽章与强调边框，CTA 文案简短、套餐名放在无障碍名称中', () => {
    const html = render(plans)
    expect(html).toContain(m.pricing_page_recommended())
    expect(html).toContain('ring-primary')
    expect(html).toContain(
      `aria-label="${m.pricing_page_subscribe_label({ name: 'Fixture subscription' })}"`,
    )
    expect(html).toContain(`>${m.pricing_page_subscribe()}</a>`)
  })

  it('年付模式下只有月价的订阅回退显示月价并说明', () => {
    const pro = subscriptions.find((plan) => plan.key === 'pro')
    if (!pro) throw new Error('示例目录缺少 Pro')
    const monthlyOnly: PricingPlan = {
      ...pro,
      key: 'monthly-only',
      name: 'Monthly only',
      highlighted: false,
      prices: [{ interval: 'month', amount: 900, currency: 'USD' }],
    }
    expect(subscriptionDisplayPrice(monthlyOnly, 'year')).toMatchObject({
      interval: 'month',
      monthlyOnly: true,
    })
    const html = render([...subscriptions, monthlyOnly], 'year')
    expect(html).toContain('$9<')
    expect(html).toContain(m.pricing_page_note_monthly_only())
  })

  it('年付节省比例各套餐不同时显示「最高省」，积分包有效期来自套餐数据', () => {
    expect(yearlySavings(subscriptions)).toEqual({ max: 17, uniform: true })
    const varied = [
      ...subscriptions,
      {
        prices: [
          { interval: 'month' as const, amount: 1000, currency: 'USD' },
          { interval: 'year' as const, amount: 9000, currency: 'USD' },
        ],
      },
    ]
    expect(yearlySavings(varied)).toEqual({ max: 25, uniform: false })
    expect(packExpiryDays(packs)).toBe(365)
    expect(packExpiryDays([{ creditExpiryDays: null }])).toBeNull()
  })
})
