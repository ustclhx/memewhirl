import { Button } from '@memewhirl/ui'
import { ArrowDown, ArrowRight, ImageIcon, Plus, SlidersHorizontal } from '@memewhirl/ui/icons'
import { ArrowUpRight, BrandButton, Clapperboard } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { m } from '../../../paraglide/messages.js'
import { PageBreadcrumb, staticTrail } from '../../marketing/page-links.tsx'
import { landingMemes } from '../../memes/config.ts'
import { OBSESSION_PATH } from '../../obsession/seo.ts'
import { JsonLd } from '../../seo/json-ld.tsx'
import { faqData } from '../../seo/structured-data.ts'
import { clipPrice, klingCostFaq } from '../faq.ts'
import { formatDate, formatUsd } from '../format.ts'
import { findRate, KLING_WEB, oldestCheckedAt, RATES } from '../rates.ts'
import { KLING_COST_PATH, KLING_COST_UPDATED } from '../seo.ts'
import { Calculator } from './calculator.tsx'
import { Compare } from './compare.tsx'
import { container, Section, SourceLink, withoutArrow } from './parts.tsx'

/**
 * Kling 4.5 免费说明与成本计算器（openspec add-kling-cost-page）。独立指南：不用对方标志、截图或仿制界面，
 * 不放生成框与领取按钮。正文、示例与价格表都在预渲染 HTML 里，没有脚本也能读。
 */
export function KlingCostPage() {
  const faq = klingCostFaq()
  return (
    <>
      <Hero />
      <Section id="free" title={m.kling_cost_free_title()}>
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          <Steps
            steps={[
              m.kling_cost_free_step_1(),
              m.kling_cost_free_step_2(),
              m.kling_cost_free_step_3(),
              m.kling_cost_free_step_4(),
            ]}
          />
          <div className="grid content-start gap-6">
            <Prose
              title={m.kling_cost_free_credits_title()}
              text={m.kling_cost_free_credits_body()}
            />
            <Prose title={m.kling_cost_free_short_title()} text={m.kling_cost_free_short_body()} />
          </div>
        </div>
      </Section>
      <Section
        id="calculator"
        title={m.kling_cost_calc_title()}
        intro={
          <p className="max-w-3xl text-muted-foreground text-title">{m.kling_cost_calc_intro()}</p>
        }
      >
        {/* 没有脚本时计算器自行隐藏、这句说明出现（同一个媒体条件）；首屏示例与价格表照常可用 */}
        <p className="hidden rounded-lg bg-muted p-4 text-title noscript:block">
          {m.kling_cost_noscript()}
        </p>
        <Calculator />
      </Section>
      <Compare />
      <Nudge />
      <Section id="faq" title={m.kling_cost_faq_title()}>
        <div className="divide-y border-y">
          {faq.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 font-semibold text-title outline-none hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) [&::-webkit-details-marker]:hidden">
                {item.q}
                <Plus
                  aria-hidden="true"
                  className="size-5 shrink-0 transition-transform group-open:rotate-45 motion-reduce:transition-none"
                />
              </summary>
              <p className="max-w-3xl pb-6 text-muted-foreground text-title">{item.a}</p>
            </details>
          ))}
        </div>
        {/* 问答结构化数据随正文输出：写在路由 head 会进所有页面都下载的路由树 */}
        <JsonLd data={faqData(faq)} />
      </Section>
      <section
        aria-labelledby="about-guide"
        className={`${container} grid gap-3 pb-16 text-body text-muted-foreground md:pb-24`}
      >
        <h2 id="about-guide" className="font-semibold text-foreground">
          {m.kling_cost_disclaimer_title()}
        </h2>
        <p className="max-w-3xl">{m.kling_cost_disclaimer_full()}</p>
        <p>{m.kling_cost_updated({ date: formatDate(KLING_COST_UPDATED) })}</p>
      </section>
    </>
  )
}

function Hero() {
  return (
    <div className={`${container} pt-4 md:pt-6`}>
      <PageBreadcrumb trail={staticTrail(KLING_COST_PATH)} current={m.kling_cost_breadcrumb()} />
      <div className="grid gap-4 border-b pb-8 md:pt-6 md:pb-12 lg:grid-cols-2 lg:items-center lg:gap-12">
        <div className="grid content-start gap-4">
          <p className="font-semibold text-caption text-primary-text md:text-body">
            {m.kling_cost_hero_badge({ date: formatDate(oldestCheckedAt(RATES)) })}
          </p>
          <h1 className="text-balance font-display text-poster-md uppercase md:text-poster">
            {m.kling_cost_h1()}
          </h1>
          <p className="text-pretty text-title md:text-heading">{m.kling_cost_hero_answer()}</p>
          <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
            <BrandButton asChild>
              <a
                href={KLING_WEB.sourceUrl}
                target="_blank"
                rel="nofollow noopener"
                aria-label={m.kling_cost_hero_link_kling_aria()}
              >
                {withoutArrow(m.kling_cost_hero_link_kling())}
                <ArrowUpRight aria-hidden="true" />
              </a>
            </BrandButton>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="h-11 rounded-full px-6 font-semibold text-title"
            >
              <a href="#calculator">
                {m.kling_cost_hero_link_calc()}
                <ArrowDown aria-hidden="true" />
              </a>
            </Button>
          </div>
          <p className="text-caption text-muted-foreground md:text-body">
            {m.kling_cost_hero_disclaimer()} {m.kling_cost_hero_credits_separate()}
          </p>
        </div>
        <Example />
      </div>
    </div>
  )
}

/** 首屏示例：同一平台两种画质各自直出一条的价格，不随计算器输入变化；任一费率未确认时整块不显示 */
function Example() {
  const source = findRate(RATES, 'fal', 'direct', '480p')
  const draft = clipPrice(RATES, 'fal', '480p', 5)
  const full = clipPrice(RATES, 'fal', '1080p', 5)
  if (!source || draft === null || full === null) return null
  return (
    <section
      aria-label={m.kling_cost_calc_default_title()}
      className="grid gap-4 rounded-lg border border-transparent bg-stage p-4 text-stage-foreground md:gap-6 md:p-6 dark:border-border"
    >
      {/* 胶片孔只作装饰 */}
      <div aria-hidden="true" className="flex justify-between">
        {Array.from({ length: 14 }, (_, index) => `hole-${index}`).map((key) => (
          <span key={key} className="h-2 w-3 rounded-sm bg-stage-foreground/15" />
        ))}
      </div>
      <p className="flex items-center gap-2 font-semibold text-title">
        <Clapperboard aria-hidden="true" className="size-5 shrink-0" />
        {m.kling_cost_calc_default_title()}
      </p>
      <dl className="grid grid-cols-2 divide-x divide-stage-foreground/15 border-stage-foreground/15 border-y py-4 md:py-6">
        {[
          { label: '480p', value: draft },
          { label: '1080p', value: full },
        ].map((item) => (
          <div key={item.label} className="grid gap-2 last:pl-4 md:gap-6 md:last:pl-6">
            <dt className="font-semibold text-title">{item.label}</dt>
            <dd className="font-display text-lime text-poster-md md:text-poster-lg">
              {formatUsd(item.value)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-caption text-stage-muted md:text-body">
        {m.kling_cost_calc_default_note()}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 text-caption text-stage-muted">
        <SourceLink
          href={source.sourceUrl}
          platform={source.name}
          className="text-stage-foreground hover:text-lime focus-visible:outline-lime"
        />
        <span>{m.kling_cost_compare_checked({ date: formatDate(source.checkedAt) })}</span>
      </div>
    </section>
  )
}

function Steps({ steps }: { steps: readonly string[] }) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明
    <ol role="list" className="m-0 grid list-none content-start gap-4 p-0">
      {steps.map((step, index) => (
        <li key={step} className="flex items-start gap-3">
          {/* 编号由有序列表语义表达，圆形数字只作视觉 */}
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-lime font-bold text-lime-foreground text-title"
          >
            {index + 1}
          </span>
          <p className="pt-1 text-title">{step}</p>
        </li>
      ))}
    </ol>
  )
}

function Prose({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid gap-2">
      <h3 className="font-bold text-heading">{title}</h3>
      <p className="text-muted-foreground text-title">{text}</p>
    </div>
  )
}

const nudgeLink =
  'inline-flex items-center gap-1 rounded-sm font-semibold text-title text-primary-text underline underline-offset-4 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) pointer-coarse:min-h-11'

/** 引到本站自己的梗工具：写明与 Kling 是两套系统，不带入计算器里的输入 */
function Nudge() {
  const headbop = landingMemes.find((meme) => meme.id === 'headbop')
  return (
    <section aria-labelledby="own-tools" className={`${container} pb-8 md:pb-12`}>
      <div className="grid gap-4 rounded-lg border bg-card p-4 md:p-6">
        <div className="grid gap-2">
          <h2 id="own-tools" className="font-display text-poster-sm uppercase">
            {m.kling_cost_nudge_title()}
          </h2>
          <p className="text-muted-foreground text-title">{m.kling_cost_nudge_body()}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 md:gap-6">
          {headbop && (
            <NudgeItem
              icon={<ImageIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />}
              note={m.kling_cost_nudge_headbop_note()}
            >
              <Link
                to="/$memeSlug"
                params={{ memeSlug: headbop.slug }}
                preload={false}
                className={nudgeLink}
              >
                {m.kling_cost_nudge_headbop()}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            </NudgeItem>
          )}
          <NudgeItem
            icon={<SlidersHorizontal aria-hidden="true" className="mt-0.5 size-5 shrink-0" />}
            note={m.kling_cost_nudge_obsession_note()}
          >
            <Link to={OBSESSION_PATH} preload={false} className={nudgeLink}>
              {m.kling_cost_nudge_obsession()}
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </NudgeItem>
        </div>
      </div>
    </section>
  )
}

function NudgeItem({
  icon,
  note,
  children,
}: {
  icon: ReactNode
  note: string
  children: ReactNode
}) {
  return (
    <div className="flex items-start gap-2 border-t pt-4">
      {icon}
      <div className="grid justify-items-start gap-1">
        {children}
        <p className="text-body text-muted-foreground">{note}</p>
      </div>
    </div>
  )
}
