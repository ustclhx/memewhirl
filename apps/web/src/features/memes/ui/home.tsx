import { BrandButton } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { templateConfig } from '../../../server/template-config.ts'
import { localized } from '../../marketing/localized.ts'
import { memes } from '../config.ts'
import { memeGridLayout } from '../layout.ts'
import type { MemePublic } from '../types.ts'
import { AiBadge, ExampleVideo, MemeTag } from './media.tsx'

// 内容最大 1280，内边距另计：1440 桌面时内容离窗边 80。
export const pageContainer = 'mx-auto box-content max-w-7xl px-4 md:px-8 lg:px-16'

// 注册赠送只在积分开启且配置了数额时提示；数额读模板配置，与发放一致
const signupBonus = templateConfig.credits.enabled ? templateConfig.billing.signupBonusCredits : 0

/** 竖版示例视频：近黑舞台底、右上 AI GENERATED、左下黄绿梗名（规格第 5 节） */
export function ExampleTile({
  meme,
  featured,
  className,
}: {
  meme: MemePublic
  featured: boolean
  className?: string
}) {
  return (
    <figure
      className={
        featured
          ? `relative aspect-9/16 overflow-hidden rounded-xl bg-stage outline-3 outline-lime outline-offset-4 ${className ?? ''}`
          : `relative aspect-9/16 overflow-hidden rounded-xl bg-stage ${className ?? ''}`
      }
    >
      <ExampleVideo
        src={meme.example.video}
        poster={meme.example.poster}
        label={m.memes_example_label({ name: meme.name })}
      />
      <AiBadge className="absolute top-3 right-3" />
      <MemeTag className="absolute bottom-3 left-3">{meme.name}</MemeTag>
    </figure>
  )
}

export function HomeHero() {
  const [main, second] = memes
  return (
    <section className="py-12 md:py-16">
      <div className={`${pageContainer} grid items-center gap-12 md:grid-cols-2`}>
        <div className="grid content-start justify-items-start gap-6">
          <h1 className="font-display text-poster uppercase md:text-poster-xl">
            {m.memes_hero_title_1()}
            <br />
            {m.memes_hero_title_2()}
          </h1>
          <p className="max-w-xl text-heading text-muted-foreground">{m.memes_hero_intro()}</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <BrandButton asChild>
              <Link to="/create" data-link-zone="action">
                {m.memes_hero_cta()}
              </Link>
            </BrandButton>
            {/* 规格第 5 节：次要入口是文字链接，不做第二个按钮 */}
            <a
              href="#steps"
              className="py-3 font-semibold text-body underline underline-offset-4 hover:text-muted-foreground"
            >
              {m.memes_hero_how()}
            </a>
          </div>
          {signupBonus > 0 && (
            <p className="text-body text-muted-foreground">
              {m.memes_hero_bonus({ count: signupBonus })}
            </p>
          )}
        </div>
        {main && (
          <div className="flex items-end justify-center gap-4 md:justify-end">
            {second && (
              <ExampleTile meme={second} featured={false} className="w-36 -rotate-4 md:w-48" />
            )}
            <ExampleTile meme={main} featured className="w-48 md:w-72" />
          </div>
        )}
      </div>
    </section>
  )
}

/** 梗卡片：卡片数决定列数与图片比例（layout.ts），整张卡片链到梗页 */
export function MemeCards({ items = memes }: { items?: readonly MemePublic[] }) {
  const layout = memeGridLayout(items.length)
  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明
    <ul role="list" className={`m-0 grid list-none gap-6 p-0 ${layout.gridClass}`}>
      {items.map((meme) => (
        <li key={meme.id}>
          <Link
            to="/$memeSlug"
            params={{ memeSlug: meme.slug }}
            className="group flex h-full flex-col overflow-hidden rounded-lg border bg-card transition-colors hover:border-control-border"
          >
            <img
              src={meme.card.image}
              alt=""
              loading="lazy"
              // 竖图裁成横幅时保留靠上的脸和耳朵；横图保持水平居中。
              style={{ objectPosition: '50% 25%' }}
              className={`w-full bg-muted object-cover ${layout.imageClass}`}
            />
            <div className="grid gap-2 p-4 md:p-6">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-poster-sm uppercase">{meme.name}</h3>
                <span className="shrink-0 rounded-full bg-lime px-3 py-1 font-semibold text-caption text-lime-foreground">
                  {m.memes_card_credits({ count: meme.credits })}
                </span>
              </div>
              <p className="text-body text-muted-foreground">{meme.card.line}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function PickMeme({ items = memes }: { items?: readonly MemePublic[] }) {
  return (
    <section aria-labelledby="pick-title" className="py-16 md:py-24">
      <div className={`${pageContainer} grid gap-12`}>
        <h2 id="pick-title" className="font-display text-poster-md uppercase md:text-poster-lg">
          {m.memes_pick_title()}
        </h2>
        <MemeCards items={items} />
      </div>
    </section>
  )
}

/** 三步：黄绿圆形编号 56（规格第 5 节）；步骤文字来自模板配置 marketing.steps */
export function HowItWorks() {
  const steps = templateConfig.marketing.steps
  if (steps.length === 0) return null
  return (
    <section id="steps" aria-labelledby="steps-title" className="scroll-mt-4 py-16 md:py-24">
      <div className={`${pageContainer} grid gap-12`}>
        <h2 id="steps-title" className="font-display text-poster-md uppercase md:text-poster-lg">
          {m.memes_steps_title()}
        </h2>
        {/* biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明 */}
        <ol role="list" className="m-0 grid list-none gap-8 p-0 md:grid-cols-3">
          {steps.map((step, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 配置顺序即序号
            <li key={index} className="flex items-start gap-4">
              {/* 编号由有序列表语义表达，圆形数字只作视觉 */}
              <span
                aria-hidden="true"
                className="flex size-14 shrink-0 items-center justify-center rounded-full bg-lime font-display text-heading-lg text-lime-foreground"
              >
                {String(index + 1).padStart(2, '0')}
              </span>
              <div className="grid gap-1">
                <h3 className="font-bold text-title">{localized(step.title)}</h3>
                <p className="text-body text-muted-foreground">{localized(step.description)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
