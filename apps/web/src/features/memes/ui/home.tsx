import { memeGenerationOpen } from '@memewhirl/config/meme-generation'
import { BrandButton } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { templateConfig } from '../../../server/template-config.ts'
import { localized } from '../../marketing/localized.ts'
import { memePage, memes } from '../config.ts'
import { homeHeroMemes } from '../hero.ts'
import { memeGridLayout } from '../layout.ts'
import type { MemePublic } from '../types.ts'
import { pageContainer } from './container.ts'
import { ExampleTile } from './media.tsx'

// 页面容器单独成模块，首屏以下的说明区块（guide.tsx）引用它时不必依赖本文件
export { pageContainer }

// 注册赠送只在积分开启且配置了数额时提示；数额读模板配置，与发放一致
const signupBonus = templateConfig.credits.enabled ? templateConfig.billing.signupBonusCredits : 0

/** 真实生成暂未开放时的说明（首页、梗落地页与生成页共用同一句）；开放时为 null */
export function generationClosedNotice(
  open: boolean = memeGenerationOpen(),
): { title: string; next: string | null } | null {
  if (open) return null
  return {
    title: m.memes_closed_title(),
    next: signupBonus > 0 ? m.memes_closed_bonus({ count: signupBonus }) : null,
  }
}

/** 生成入口旁的一行说明：与入口下方原有的灰色说明同一样式，不改版式 */
export function GenerationClosedLine() {
  const notice = generationClosedNotice()
  if (!notice) return null
  return (
    <p className="text-body text-muted-foreground" data-testid="generation-closed">
      {notice.next ? `${notice.title} ${notice.next}` : notice.title}
    </p>
  )
}

// 首页各节之间统一 96（上一节下边距 48 + 下一节上边距 48，设计师第 2 轮）
export function HomeHero() {
  const [main, second] = homeHeroMemes()
  return (
    <section className="py-12 md:pt-16">
      {/* 桌面用弹性排布：示例区按卡片实际宽度（288 + 16 + 240）占位，文字区让出余下宽度，较窄桌面也不压小卡 */}
      <div className={`${pageContainer} grid items-center gap-12 lg:flex lg:justify-between`}>
        <div className="grid min-w-0 content-start justify-items-start gap-6 lg:flex-1">
          <h1 className="font-display text-poster uppercase xl:text-poster-xl">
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
          {/* 真实生成暂未开放时，同一位置改写暂未开放的说明（已含注册赠送） */}
          {generationClosedNotice() ? (
            <GenerationClosedLine />
          ) : (
            signupBonus > 0 && (
              <p className="text-body text-muted-foreground">
                {m.memes_hero_bonus({ count: signupBonus })}
              </p>
            )
          )}
        </div>
        {main && (
          <div className="flex items-end justify-center gap-4 lg:shrink-0 lg:justify-end">
            {/* 手机上小卡 128、主卡 176，上移到主卡下半部分，360 宽也不超出屏幕（设计师第 3 轮）；桌面小卡 240 */}
            {second && (
              <ExampleTile
                meme={second}
                compact
                className="mb-16 w-32 shrink-0 -rotate-4 md:mb-0 md:w-60"
              />
            )}
            <ExampleTile meme={main} featured className="w-44 shrink-0 md:w-72" />
          </div>
        )}
      </div>
    </section>
  )
}

/** 梗卡片：卡片数决定列数与图片比例（layout.ts），整张卡片链到梗页（预置动作链到宿主页里的区块） */
export function MemeCards({ items = memes }: { items?: readonly MemePublic[] }) {
  const layout = memeGridLayout(items.length)
  return (
    // biome-ignore lint/a11y/noRedundantRoles: list-none 会让 Safari 读屏丢失列表语义，需显式声明
    <ul role="list" className={`m-0 grid list-none gap-6 p-0 ${layout.gridClass}`}>
      {items.map((meme) => {
        const page = memePage(meme)
        return (
          <li key={meme.id}>
            <Link
              to="/$memeSlug"
              params={{ memeSlug: page.slug }}
              {...(page.hash ? { hash: page.hash } : {})}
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
        )
      })}
    </ul>
  )
}

export function PickMeme({ items = memes }: { items?: readonly MemePublic[] }) {
  return (
    <section aria-labelledby="pick-title" className="py-12">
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
    <section id="steps" aria-labelledby="steps-title" className="scroll-mt-4 py-12 md:pb-24">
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

/**
 * 首页常见问题：首屏以下的说明（home-guide.tsx）与 FAQPage 结构化数据共用。放在本文件而不是说明区块里：
 * 路由 head 也要用它，若放在只有首页组件引用的文件，该文件会被打进路由树分包，首页首屏脚本因此多下载整个路由树。
 */
export function homeFaq(): { q: string; a: string }[] {
  return [
    ...(signupBonus > 0 ? [{ q: m.memes_home_faq_free_q(), a: m.memes_home_faq_free_a() }] : []),
    { q: m.memes_home_faq_start_q(), a: m.memes_home_faq_start_a() },
    { q: m.memes_home_faq_cost_q(), a: m.memes_home_faq_cost_a() },
    { q: m.memes_home_faq_time_q(), a: m.memes_home_faq_time_a() },
    { q: m.memes_home_faq_sound_q(), a: m.memes_home_faq_sound_a() },
    { q: m.memes_home_faq_label_q(), a: m.memes_home_faq_label_a() },
    { q: m.memes_home_faq_files_q(), a: m.memes_home_faq_files_a() },
    { q: m.memes_home_faq_blocked_q(), a: m.memes_home_faq_blocked_a() },
    { q: m.memes_home_faq_screenshot_q(), a: m.memes_home_faq_screenshot_a() },
    { q: m.memes_home_faq_picture_q(), a: m.memes_home_faq_picture_a() },
    { q: m.memes_home_faq_delete_q(), a: m.memes_home_faq_delete_a() },
    { q: m.memes_home_faq_install_q(), a: m.memes_home_faq_install_a() },
  ]
}
