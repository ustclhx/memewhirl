import { Check, X } from '@memewhirl/ui/icons'
import type { ReactNode } from 'react'
import { m } from '../../../paraglide/messages.js'
import { pageContainer } from './container.ts'

// 首屏以下说明区块（做法、选图建议、用途、常见问题）：首页与各梗落地页共用，沿用首页步骤、梗卡片与常见问题的样式。

// 大字标题在窄屏上平衡换行，避免末行只剩一个词
const sectionTitle = 'font-display text-poster-md uppercase text-balance md:text-poster-lg'

/** 一个说明区块：h2、可选导语、内容；间距由调用方按所在页面的节奏传入 */
export function GuideSection({
  id,
  title,
  intro,
  className = 'pt-16',
  children,
}: {
  id: string
  title: string
  intro?: string | undefined
  className?: string
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`scroll-mt-4 ${className}`}>
      <div className={`${pageContainer} grid gap-12`}>
        <div className="grid gap-4">
          <h2 id={`${id}-title`} className={sectionTitle}>
            {title}
          </h2>
          {intro && <p className="max-w-3xl text-body text-muted-foreground">{intro}</p>}
        </div>
        {children}
      </div>
    </section>
  )
}

// 列数写完整类名，Tailwind 才能生成；三步沿用首页三列，四步平板两列、桌面一行
const stepColumns = (count: number) =>
  count === 3 ? 'md:grid-cols-3' : count === 4 ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-2'

/** 编号步骤：黄绿圆形编号 56，与首页「How it works」同一版式；步骤可只有一句说明、不带小标题 */
export function NumberedSteps({
  steps,
}: {
  steps: readonly { readonly title?: string; readonly text: string }[]
}) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明
    <ol role="list" className={`m-0 grid list-none gap-8 p-0 ${stepColumns(steps.length)}`}>
      {steps.map((step, index) => (
        <li key={step.title ?? step.text} className="flex items-start gap-4">
          {/* 编号由有序列表语义表达，圆形数字只作视觉 */}
          <span
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-full bg-lime font-display text-heading-lg text-lime-foreground"
          >
            {String(index + 1).padStart(2, '0')}
          </span>
          <div className="grid gap-1">
            {step.title && <h3 className="font-bold text-title">{step.title}</h3>}
            <p className={step.title ? 'text-body text-muted-foreground' : 'pt-4 text-body'}>
              {step.text}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}

/** 选图建议：「效果好」与「避免」两张卡片 */
export function TipLists({ good, avoid }: { good: readonly string[]; avoid: readonly string[] }) {
  const lists = [
    { key: 'good', title: m.memes_tips_good(), items: good, Icon: Check, tone: 'text-success' },
    {
      key: 'avoid',
      title: m.memes_tips_avoid(),
      items: avoid,
      Icon: X,
      tone: 'text-muted-foreground',
    },
  ] as const
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {lists.map(({ key, title, items, Icon, tone }) => (
        <div key={key} className="grid content-start gap-4 rounded-lg border bg-card p-4 md:p-6">
          <h3 className="font-bold text-title">{title}</h3>
          {/* biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明 */}
          <ul role="list" className="m-0 grid list-none gap-3 p-0">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2 text-body">
                <Icon aria-hidden="true" className={`mt-1 size-4 shrink-0 ${tone}`} />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/**
 * 带小标题的说明卡片（用途、流程说明），与梗卡片同一卡片样式。四张时平板两列、宽桌面一行四张；
 * 五张时平板与窄桌面 3+2、宽桌面（1280 起）一行五张，不留单独一张的空行（设计师看图意见）。
 */
export function InfoCards({
  items,
}: {
  items: readonly { readonly title: string; readonly text: string }[]
}) {
  const columns =
    items.length === 5 ? 'md:grid-cols-3 xl:grid-cols-5' : 'md:grid-cols-2 xl:grid-cols-4'
  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明
    <ul role="list" className={`m-0 grid list-none gap-6 p-0 ${columns}`}>
      {items.map((item) => (
        <li
          key={item.title}
          className="grid content-start gap-2 rounded-lg border bg-card p-4 md:p-6"
        >
          <h3 className="font-bold text-title">{item.title}</h3>
          <p className="text-body text-muted-foreground">{item.text}</p>
        </li>
      ))}
    </ul>
  )
}

/** 常见问题：原生 details 默认展开，正文无需脚本即可读到；问答与页面的 FAQPage 结构化数据同源 */
export function FaqList({
  items,
}: {
  items: readonly { readonly q: string; readonly a: string }[]
}) {
  return (
    <div className="grid max-w-3xl divide-y rounded-lg border bg-card">
      {items.map((item) => (
        <details key={item.q} className="group p-4 md:p-6" open>
          <summary className="cursor-pointer list-none font-bold text-title marker:hidden">
            {item.q}
          </summary>
          <p className="mt-2 text-body text-muted-foreground">{item.a}</p>
        </details>
      ))}
    </div>
  )
}
