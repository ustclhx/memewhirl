import { Alert, AlertDescription, AlertTitle, Badge, Button, cn } from '@memewhirl/ui'
import {
  Calendar,
  Check,
  ChevronDown,
  CircleAlert,
  Clock,
  CreditCard,
  Package,
  Plus,
} from '@memewhirl/ui/icons'
import { Link, useHydrated } from '@tanstack/react-router'
import { type ComponentType, type ReactNode, useState } from 'react'
import { m } from '../../paraglide/messages.js'
import { getLocale } from '../../paraglide/runtime.js'
import { templateConfig } from '../../server/template-config.ts'
import { pricingPackExpiry, pricingPacksCopy } from '../billing/expiry-copy.ts'
import { estimatePackVideos, packCreditDetail } from '../billing/pack-copy.ts'
import { rememberPackClick } from '../billing/pack-intent.ts'
import { type FreeLaneRule, getQueueCopy } from '../memes/queue-copy.ts'
import { NumberedSteps } from '../memes/ui/guide.tsx'
import { JsonLd } from '../seo/json-ld.tsx'
import { faqData } from '../seo/structured-data.ts'
import { Bone } from '../shared/bone.tsx'
import {
  type BillingInterval,
  type groupPricingPlans,
  type PricingFeature,
  type PricingPlan,
  packExpiryDays,
  planPrice,
  pricingFeatures,
  subscriptionDisplayPrice,
  yearlySavings,
} from './pricing-data.ts'
import { pricingFaqItems } from './pricing-faq.ts'
import { formatPrice } from './sections/pricing.tsx'

export type PricingGroupsData = ReturnType<typeof groupPricingPlans<PricingPlan>>

const credits = (count: number) => new Intl.NumberFormat(getLocale()).format(count)

/** 套餐分组决定首屏文案：只有一种类型时不提叠加使用 */
export type PricingKind = 'both' | 'subscriptions' | 'packs'

export function pricingKind(groups: PricingGroupsData): PricingKind {
  if (groups.subscriptions.length > 0 && groups.creditPacks.length === 0) return 'subscriptions'
  if (groups.subscriptions.length === 0) return 'packs'
  return 'both'
}

const heroCopy = {
  both: () => [m.pricing_page_title(), m.pricing_page_subtitle()],
  subscriptions: () => [
    m.pricing_page_title_subscriptions(),
    m.pricing_page_subtitle_subscriptions(),
  ],
  packs: () => [m.pricing_page_title_packs(), m.pricing_page_subtitle_packs()],
} as const

/** 定价页首屏：标题与说明，加载、错误与空状态用默认文案 */
export function PricingHero({ kind = 'packs' }: { kind?: PricingKind | undefined }) {
  const [title, subtitle] = heroCopy[kind]()
  return (
    <section className="px-4 pt-8 pb-12 md:px-8">
      <div className="mx-auto grid max-w-3xl justify-items-center gap-4 text-center">
        <h1 className="font-display text-poster-md uppercase md:text-poster">{title}</h1>
        <p className="max-w-2xl text-heading text-muted-foreground">{subtitle}</p>
      </div>
    </section>
  )
}

/** 积分规则条：只在订阅与积分包并存时说明叠加和扣费顺序 */
export function PricingFacts({ packExpiry }: { packExpiry: number | null }) {
  const facts = [
    {
      icon: Calendar,
      title: m.pricing_page_fact_monthly_title(),
      desc: m.pricing_page_fact_monthly_desc(),
    },
    { icon: Package, ...pricingPacksCopy(packExpiry) },
    {
      icon: Plus,
      title: m.pricing_page_fact_stack_title(),
      desc: m.pricing_page_fact_stack_desc(),
    },
    {
      icon: Clock,
      title: m.pricing_page_fact_order_title(),
      desc: m.pricing_page_fact_order_desc(),
    },
  ]
  return (
    <section aria-label={m.pricing_page_facts_label()} className="px-4 pb-12 md:px-8">
      <FactGrid facts={facts} className="mx-auto max-w-6xl" />
    </section>
  )
}

type Fact = { icon: ComponentType<{ className?: string }>; title: string; desc: string }

/**
 * 积分规则条：间隙露出边框色作分隔线，任意列数下都不需要按位置判断边框。
 * 价格区上方的规则条是一行短事实；价格区下方的说明区块里每条有自己的小标题（headings 时用 h3）
 */
function FactGrid({
  facts,
  headings = false,
  className = '',
}: {
  facts: readonly Fact[]
  headings?: boolean
  className?: string
}) {
  return (
    <ul
      className={cn(
        'grid gap-px overflow-hidden rounded-xl bg-border shadow-surface-2 sm:grid-cols-2 lg:grid-cols-4',
        className,
      )}
    >
      {facts.map(({ icon: Icon, title, desc }) => (
        <li key={title} className="flex gap-3 bg-card p-4">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-active"
          >
            <Icon className="size-4" />
          </span>
          {headings ? (
            <div className="grid content-start gap-1">
              <h3 className="font-semibold text-subtitle">{title}</h3>
              <p className="text-caption text-muted-foreground">{desc}</p>
            </div>
          ) : (
            <span className="grid gap-0.5">
              <span className="font-semibold text-subtitle">{title}</span>
              <span className="text-caption text-muted-foreground">{desc}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * 订阅与积分包并列：月付/年付切换只作用于订阅组；只有积分包时不显示切换与订阅组，
 * 只有订阅时订阅组占满宽度。两组都没有时显示空状态。
 */
export function PricingGroups({
  groups,
  paymentsAvailable,
  initialInterval = 'month',
}: {
  groups: PricingGroupsData
  paymentsAvailable: boolean
  initialInterval?: BillingInterval
}) {
  const [interval, setInterval] = useState<BillingInterval>(initialInterval)
  if (groups.subscriptions.length === 0 && groups.creditPacks.length === 0) return <PricingEmpty />
  const both = groups.subscriptions.length > 0 && groups.creditPacks.length > 0
  const PackGroup = both ? 'section' : 'div'
  const hasYearly = groups.subscriptions.some((plan) =>
    plan.prices.some((price) => price.interval === 'year'),
  )
  const saving = yearlySavings(groups.subscriptions)
  const packExpiry = packExpiryDays(groups.creditPacks)
  // 免费套餐的 0 元按首个付费订阅的币种显示
  const currency =
    groups.subscriptions.flatMap((plan) => plan.prices)[0]?.currency ??
    groups.creditPacks.flatMap((plan) => plan.prices)[0]?.currency ??
    'usd'
  return (
    <div className="grid gap-4">
      <div className={cn('grid items-start gap-8', both && 'lg:grid-cols-10')}>
        {groups.subscriptions.length > 0 && (
          <section aria-labelledby="pricing-subscriptions" className="grid gap-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <GroupHeading
                id="pricing-subscriptions"
                title={m.pricing_page_subscriptions()}
                desc={m.pricing_page_subscriptions_desc()}
              />
              {hasYearly && (
                // 触屏上间距加到 8：小号按钮扩大的点击区域不盖住相邻选项（设计规范 §4 触控目标）
                <fieldset className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5 pointer-coarse:gap-2">
                  <legend className="sr-only">{m.pricing_page_cycle()}</legend>
                  {(['month', 'year'] as const).map((value) => (
                    <Button
                      key={value}
                      type="button"
                      size="compact"
                      variant={interval === value ? 'outline' : 'ghost'}
                      aria-pressed={interval === value}
                      className={cn(interval === value && 'bg-surface-3 shadow-surface-2')}
                      onClick={() => setInterval(value)}
                    >
                      {value === 'month' ? m.pricing_page_monthly() : m.pricing_page_yearly()}
                      {value === 'year' && saving.max > 0 && (
                        <Badge color="green" size="compact">
                          {saving.uniform
                            ? m.pricing_page_save({ percent: saving.max })
                            : m.pricing_page_save_up_to({ percent: saving.max })}
                        </Badge>
                      )}
                    </Button>
                  ))}
                </fieldset>
              )}
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
              {groups.subscriptions.map((plan) => (
                <SubscriptionCard
                  key={plan.key}
                  plan={plan}
                  interval={interval}
                  currency={currency}
                />
              ))}
            </ul>
          </section>
        )}
        {groups.creditPacks.length > 0 && (
          <PackGroup
            aria-labelledby={both ? 'pricing-packs' : undefined}
            className="grid gap-4 lg:col-span-3"
          >
            {both && (
              <div className="flex min-h-8 items-center">
                <GroupHeading
                  id="pricing-packs"
                  title={m.pricing_page_packs()}
                  desc={pricingPacksCopy(packExpiry).group}
                />
              </div>
            )}
            <ul className={cn('grid gap-3', !both && 'sm:grid-cols-2 lg:grid-cols-3')}>
              {groups.creditPacks.map((plan) => (
                <PackRow key={plan.key} plan={plan} heading={both ? 'h3' : 'h2'} />
              ))}
            </ul>
            {both && (
              <p className="text-caption text-muted-foreground">{m.pricing_page_pack_order()}</p>
            )}
          </PackGroup>
        )}
      </div>
      {!paymentsAvailable && (
        <p role="status" className="text-caption text-muted-foreground">
          {m.pricing_page_payments_unavailable()}
        </p>
      )}
    </div>
  )
}

function GroupHeading({
  id,
  title,
  desc,
}: {
  id: string
  title: string
  desc?: string | undefined
}) {
  return (
    <div className="grid gap-0.5">
      <h2 id={id} className="font-display text-heading-lg uppercase">
        {title}
      </h2>
      {desc && <p className="text-caption text-muted-foreground">{desc}</p>}
    </div>
  )
}

/** 权益文案：布尔权益只列出「有」的项，水印为负向权益不作卖点 */
function featureLabel(item: PricingFeature): string | null {
  switch (item.key) {
    case 'maxSeats':
      return m.pricing_page_feature_seats({ count: item.value })
    case 'storageGb':
      return m.pricing_page_feature_storage({ count: item.value })
    case 'maxConcurrentTasks':
      return m.pricing_page_feature_tasks({ count: item.value })
    case 'models':
      return item.value.length
        ? m.pricing_page_feature_models({ value: item.value.join(', ') })
        : null
    case 'publicApi':
      return item.value ? m.pricing_page_feature_api() : null
    case 'priorityQueue':
      return item.value ? m.pricing_page_feature_priority() : null
    default:
      return null
  }
}

function SubscriptionCard({
  plan,
  interval,
  currency,
}: {
  plan: PricingPlan
  interval: BillingInterval
  currency: string
}) {
  const locale = getLocale()
  const display = subscriptionDisplayPrice(plan, interval)
  const free = !display && plan.key === 'free'
  const note = free
    ? m.pricing_page_note_free()
    : !display
      ? '\u00a0'
      : display.monthlyOnly
        ? m.pricing_page_note_monthly_only()
        : display.interval === 'year'
          ? m.pricing_page_note_yearly({
              price: formatPrice(
                Math.round(display.price.amount / 12),
                display.price.currency,
                locale,
              ),
            })
          : m.pricing_page_note_monthly()
  const entitlements = [
    plan.credits > 0 ? m.pricing_page_credits_monthly({ count: credits(plan.credits) }) : null,
    ...pricingFeatures(plan.features).map(featureLabel),
  ].filter((item): item is string => Boolean(item))
  return (
    <li
      className={cn(
        'relative flex flex-col gap-4 rounded-xl bg-card p-6',
        plan.highlighted ? 'shadow-surface-4 ring-2 ring-primary' : 'shadow-surface-2',
      )}
    >
      {plan.highlighted && (
        <Badge color="accent" size="compact" className="-top-2.5 absolute left-6">
          {m.pricing_page_recommended()}
        </Badge>
      )}
      <h3 className="font-display text-heading-lg uppercase">{plan.name}</h3>
      <div className="grid gap-0.5">
        <p className="flex items-baseline gap-1">
          <span className="font-semibold text-display">
            {display
              ? formatPrice(display.price.amount, display.price.currency, locale)
              : free
                ? formatPrice(0, currency, locale)
                : m.pricing_page_price_unavailable()}
          </span>
          {display && (
            <span className="text-muted-foreground">
              {display.interval === 'month'
                ? m.pricing_page_per_month()
                : m.pricing_page_per_year()}
            </span>
          )}
        </p>
        <p className="text-caption text-muted-foreground">{note}</p>
      </div>
      <Button asChild variant={plan.highlighted ? 'default' : 'outline'}>
        {free ? (
          <Link to="/register" data-link-zone="action">
            {m.pricing_page_start_free()}
          </Link>
        ) : (
          <Link
            to="/app"
            data-link-zone="action"
            aria-label={m.pricing_page_subscribe_label({ name: plan.name })}
          >
            {m.pricing_page_subscribe()}
          </Link>
        )}
      </Button>
      <ul className="grid gap-2 border-t pt-4">
        {entitlements.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </li>
  )
}

function PackRow({ plan, heading: Heading }: { plan: PricingPlan; heading: 'h2' | 'h3' }) {
  const hydrated = useHydrated()
  const locale = getLocale()
  const price = planPrice(plan, 'month')
  const creditDetail = packCreditDetail(plan.name, plan.credits)
  const videos = estimatePackVideos(plan.credits)
  return (
    <li className="flex items-center gap-3 rounded-xl bg-card p-4 shadow-surface-2">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Heading className="font-display text-heading-lg uppercase">{plan.name}</Heading>
        <p className="text-caption text-muted-foreground">
          {creditDetail && `${creditDetail} · `}
          {pricingPackExpiry(plan.creditExpiryDays)}
        </p>
        {videos !== null && (
          <p className="text-caption text-muted-foreground">
            {m.billing_page_pack_videos({ count: videos })}
          </p>
        )}
      </div>
      <span className="font-semibold text-title">
        {price
          ? formatPrice(price.amount, price.currency, locale)
          : m.pricing_page_price_unavailable()}
      </span>
      <Button asChild className="min-h-11">
        <Link
          to="/app"
          search={{ pack: plan.key }}
          preload={false}
          inert={!hydrated}
          onClick={(event) => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey)
              rememberPackClick(plan.key)
          }}
          data-link-zone="action"
          aria-label={m.pricing_page_buy_label({ name: plan.name })}
        >
          {m.pricing_page_buy()}
        </Link>
      </Button>
    </li>
  )
}

// 注册赠送数额读模板配置，与发放一致；未开启时不写
const signupBonus = templateConfig.credits.enabled ? templateConfig.billing.signupBonusCredits : 0

function PricingEmpty() {
  return (
    <div className="grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-12 text-center">
      <span
        aria-hidden="true"
        className="flex h-20 w-30 items-center justify-center rounded-xl bg-active text-muted-foreground"
      >
        <CreditCard className="size-6" />
      </span>
      <h2 className="mt-1 font-display text-heading-lg uppercase">
        {m.pricing_page_empty_title()}
      </h2>
      {signupBonus > 0 && (
        <p className="max-w-md text-muted-foreground">
          {m.pricing_page_empty_desc({ count: signupBonus })}
        </p>
      )}
      <Button asChild className="mt-1">
        <Link to="/register" data-link-zone="action">
          {m.pricing_page_start_free()}
        </Link>
      </Button>
    </div>
  )
}

/** 加载态：保留分组骨架，避免数据到达后布局跳动 */
export function PricingSkeleton() {
  return (
    <div role="status" aria-label={m.pricing_page_loading()} className="grid gap-8 lg:grid-cols-10">
      <div className="grid gap-4 lg:col-span-7">
        <Bone className="h-8 w-40" />
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="grid gap-4 rounded-xl bg-card p-6 shadow-surface-2">
              <Bone className="h-5 w-24" />
              <Bone className="h-8 w-30" />
              <Bone className="h-9 w-full" />
              <div className="grid gap-2 border-t pt-4">
                <Bone className="h-3 w-4/5" />
                <Bone className="h-3 w-2/3" />
                <Bone className="h-3 w-3/4" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="grid content-start gap-3 lg:col-span-3">
        <Bone className="h-8 w-32" />
        {[0, 1, 2].map((key) => (
          <div
            key={key}
            className="flex items-center gap-3 rounded-xl bg-card p-4 shadow-surface-2"
          >
            <Bone className="h-4 flex-1" />
            <Bone className="h-5 w-14" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function PricingError({ onRetry }: { onRetry(): void }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>{m.pricing_page_error_title()}</AlertTitle>
      <AlertDescription>
        <p>{m.pricing_page_error_desc()}</p>
        <Button type="button" size="sm" variant="outline" className="mt-1" onClick={onRetry}>
          {m.pricing_page_retry()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/**
 * 定价页常见问题及其 FAQPage：排队这一问取决于水合后可能补读确认的规则，结构化数据随可见问答一起渲染，
 * 两者始终同一份（不放路由 head：head 只拿得到首读结果）
 */
export function PricingFaq({ freeLaneRule }: { freeLaneRule?: FreeLaneRule | null | undefined }) {
  const questions = pricingFaqItems(freeLaneRule)
  return (
    <section aria-labelledby="pricing-faq" className="px-4 pb-16 md:px-8 md:pb-24">
      <JsonLd data={faqData(questions)} />
      <div className="mx-auto max-w-3xl">
        <h2 id="pricing-faq" className="text-center font-display text-poster-md uppercase">
          {m.pricing_page_faq_title()}
        </h2>
        <div className="mt-6 divide-y border-y">
          {questions.map((item) => (
            <details key={item.q} open={item.open} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium marker:hidden">
                {item.q}
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                />
              </summary>
              <p className="pb-4 text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

export function PricingBody({ children }: { children: ReactNode }) {
  return (
    <section aria-label={m.pricing_page_plans_label()} className="px-4 pb-16 md:px-8">
      <div className="mx-auto max-w-6xl">{children}</div>
    </section>
  )
}

/** 价格区之后的说明文字区块：标题与几段正文 */
function PricingProse({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid content-start gap-4">
      <h2 id={id} className="font-display text-poster-md uppercase text-balance">
        {title}
      </h2>
      <div className="grid justify-items-start gap-3 text-muted-foreground">{children}</div>
    </section>
  )
}

/** 价格区之后的说明：积分怎么用、怎么买、怎么选、余额、免费积分、排队与退款；样式沿用积分规则条与梗页的编号步骤 */
export function PricingGuide({ freeLaneRule }: { freeLaneRule?: FreeLaneRule | null | undefined }) {
  const credits = [
    {
      icon: Package,
      title: m.pricing_page_credits_price_title(),
      desc: m.pricing_page_credits_price_desc(),
    },
    {
      icon: Clock,
      title: m.pricing_page_credits_hold_title(),
      desc: m.pricing_page_credits_hold_desc(),
    },
    {
      icon: Check,
      title: m.pricing_page_credits_failed_title(),
      desc: m.pricing_page_credits_failed_desc(),
    },
    {
      icon: Plus,
      title: m.pricing_page_credits_account_title(),
      desc: m.pricing_page_credits_account_desc(),
    },
  ]
  const choose = [
    { title: m.pricing_page_choose_small_title(), desc: m.pricing_page_choose_small_desc() },
    { title: m.pricing_page_choose_expiry_title(), desc: m.pricing_page_choose_expiry_desc() },
    { title: m.pricing_page_choose_tries_title(), desc: m.pricing_page_choose_tries_desc() },
    { title: m.pricing_page_choose_more_title(), desc: m.pricing_page_choose_more_desc() },
  ]
  return (
    <div className="grid gap-16 px-4 pb-16 md:px-8 md:pb-24">
      <section aria-labelledby="pricing-credits" className="mx-auto grid w-full max-w-6xl gap-6">
        <div className="grid gap-2">
          <h2 id="pricing-credits" className="font-display text-poster-md uppercase text-balance">
            {m.pricing_page_credits_title()}
          </h2>
          <p className="max-w-3xl text-muted-foreground">{m.pricing_page_credits_intro()}</p>
        </div>
        <FactGrid facts={credits} headings />
      </section>
      <section aria-labelledby="pricing-buy" className="mx-auto grid w-full max-w-6xl gap-8">
        <h2 id="pricing-buy" className="font-display text-poster-md uppercase text-balance">
          {m.pricing_page_buy_title()}
        </h2>
        <NumberedSteps
          steps={[
            {
              title: m.pricing_page_buy_step_pick_title(),
              text: m.pricing_page_buy_step_pick_desc(),
            },
            {
              title: m.pricing_page_buy_step_sign_in_title(),
              text: m.pricing_page_buy_step_sign_in_desc(),
            },
            {
              title: m.pricing_page_buy_step_pay_title(),
              text: m.pricing_page_buy_step_pay_desc(),
            },
            {
              title: m.pricing_page_buy_step_use_title(),
              text: m.pricing_page_buy_step_use_desc(),
            },
          ]}
        />
      </section>
      <section aria-labelledby="pricing-choose" className="mx-auto grid w-full max-w-6xl gap-6">
        <h2 id="pricing-choose" className="font-display text-poster-md uppercase text-balance">
          {m.pricing_page_choose_title()}
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {choose.map(({ title, desc }) => (
            <li
              key={title}
              className="grid content-start gap-2 rounded-xl bg-card p-6 shadow-surface-2"
            >
              <h3 className="font-display text-heading-lg uppercase">{title}</h3>
              <p className="text-muted-foreground">{desc}</p>
            </li>
          ))}
        </ul>
      </section>
      <div className="mx-auto grid w-full max-w-6xl gap-12 lg:grid-cols-2">
        <PricingProse id="pricing-balance" title={m.pricing_page_balance_title()}>
          <p>{m.pricing_page_balance_order()}</p>
          <p>{m.pricing_page_balance_usage()}</p>
          <p>{m.pricing_page_balance_low()}</p>
        </PricingProse>
        {signupBonus > 0 && (
          <PricingProse id="pricing-free" title={m.pricing_page_free_title()}>
            <p>{m.pricing_page_free_body()}</p>
          </PricingProse>
        )}
        <PricingProse id="pricing-lines" title={m.pricing_page_lines_title()}>
          <p>{m.pricing_page_lines_free()}</p>
          <p>{m.pricing_page_lines_ahead()}</p>
          <p>
            {m.pricing_page_lines_paid()}
            {/* 谁进优先队以确认后的排队规则为准；没确认时不写条件（与常见问题同一口径） */}
            {freeLaneRule ? ` ${getQueueCopy(freeLaneRule)}` : null}
          </p>
          <p>{m.pricing_page_lines_timeout()}</p>
        </PricingProse>
        <PricingProse id="pricing-refunds" title={m.pricing_page_refunds_title()}>
          <p>{m.pricing_page_refunds_failed()}</p>
          <p>
            {m.pricing_page_refunds_request({ count: templateConfig.billing.refundWindowDays })}
          </p>
          <p>{m.pricing_page_refunds_after()}</p>
          <Link
            to="/legal/$slug"
            params={{ slug: 'refund' }}
            className="font-semibold text-foreground underline underline-offset-4 hover:text-muted-foreground"
          >
            {m.pricing_page_refunds_policy()}
          </Link>
        </PricingProse>
      </div>
    </div>
  )
}
