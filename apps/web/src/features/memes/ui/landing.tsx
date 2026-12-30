import { BrandButton } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { PageBreadcrumb, staticTrail } from '../../marketing/page-links.tsx'
import { hostedMemes, landingMemes } from '../config.ts'
import type { MemeContent } from '../content.ts'
import { memeFaq } from '../faq.ts'
import { memeGuide } from '../guides.ts'
import { memePath } from '../layout.ts'
import type { HostedMeme, LandingMeme } from '../types.ts'
import { FaqList, GuideSection, InfoCards, NumberedSteps, TipLists } from './guide.tsx'
import { GenerationClosedLine, MemeCards, pageContainer } from './home.tsx'
import { ExampleTile } from './media.tsx'

/**
 * 梗落地页：两行 h1、导语、生成入口、示例视频、本页的预置动作，首屏以下是做法、成片说明、选图建议、选图问题与对策、用途、
 * 常见问题和其他梗（design D10）
 */
export function MemeLanding({
  meme,
  content,
  hosted = hostedMemes(meme),
}: {
  meme: LandingMeme
  /** 单独加载的说明与问答（content.ts），由路由 loader 取好 */
  content?: MemeContent | undefined
  /** 本页的预置动作；默认取梗配置，测试可传夹具 */
  hosted?: readonly HostedMeme[]
}) {
  const others = landingMemes.filter((item) => item.id !== meme.id)
  const guide = memeGuide(meme.id, content)
  const faq = memeFaq(meme, content)
  return (
    <>
      <section className="pt-6">
        <div className={`${pageContainer} grid gap-8`}>
          <PageBreadcrumb trail={staticTrail(memePath(meme.slug))} current={meme.landing.title} />
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div className="grid content-start justify-items-start gap-6">
              <h1 className="font-display text-poster uppercase xl:text-poster-xl">
                {meme.landing.h1[0]}
                <br />
                {meme.landing.h1[1]}
              </h1>
              <p className="max-w-xl text-heading text-muted-foreground">{meme.landing.intro}</p>
              <BrandButton asChild>
                <Link to="/create" search={{ meme: meme.id }} data-link-zone="action">
                  {m.memes_landing_cta({ name: meme.name.toLowerCase() })}
                </Link>
              </BrandButton>
              <p className="text-body text-muted-foreground">
                {m.memes_card_credits({ count: meme.credits })}
              </p>
              <GenerationClosedLine />
            </div>
            <div className="flex justify-center lg:justify-end">
              <ExampleTile meme={meme} featured />
            </div>
          </div>
        </div>
      </section>
      {hosted.map((item) => (
        <HostedMemeSection key={item.id} meme={item} />
      ))}
      {guide && (
        <>
          <GuideSection id="how-to" title={guide.howTo.title}>
            <NumberedSteps steps={guide.howTo.steps} />
          </GuideSection>
          <GuideSection id="about" title={guide.about.title}>
            <div className="grid max-w-3xl gap-4 text-body text-muted-foreground">
              {guide.about.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </GuideSection>
          <GuideSection id="photo-tips" title={guide.tips.title}>
            <TipLists good={guide.tips.good} avoid={guide.tips.avoid} />
          </GuideSection>
          <GuideSection id="fixes" title={guide.fixes.title}>
            <InfoCards items={guide.fixes.items} />
          </GuideSection>
          <GuideSection id="ideas" title={guide.ideas.title}>
            <InfoCards items={guide.ideas.items} />
          </GuideSection>
        </>
      )}
      {faq.length > 0 && (
        <section aria-labelledby="faq-title" className="pt-16">
          <div className={`${pageContainer} grid gap-12`}>
            <h2 id="faq-title" className="font-display text-poster-md uppercase md:text-poster-lg">
              {m.memes_landing_faq()}
            </h2>
            <FaqList items={faq} />
          </div>
        </section>
      )}
      {others.length > 0 && (
        <section aria-labelledby="more-title" className="py-16 md:py-24">
          <div className={`${pageContainer} grid gap-12`}>
            <h2 id="more-title" className="font-display text-poster-md uppercase md:text-poster-lg">
              {m.memes_landing_more()}
            </h2>
            <MemeCards items={others} />
          </div>
        </section>
      )}
    </>
  )
}

/** 宿主页里的预置动作区块：示例、一句说明和生成入口；首页卡片经锚点 #<id> 链到这里 */
function HostedMemeSection({ meme }: { meme: HostedMeme }) {
  return (
    <section id={meme.id} aria-labelledby={`${meme.id}-title`} className="scroll-mt-4 pt-16">
      <div className={`${pageContainer} grid items-center gap-12 lg:grid-cols-2`}>
        <div className="grid content-start justify-items-start gap-6">
          <h2
            id={`${meme.id}-title`}
            className="font-display text-poster-md uppercase md:text-poster-lg"
          >
            {meme.name}
          </h2>
          <p className="max-w-xl text-heading text-muted-foreground">{meme.intro}</p>
          <BrandButton asChild>
            <Link to="/create" search={{ meme: meme.id }} data-link-zone="action">
              {m.memes_landing_cta({ name: meme.name.toLowerCase() })}
            </Link>
          </BrandButton>
          <p className="text-body text-muted-foreground">
            {m.memes_card_credits({ count: meme.credits })}
          </p>
        </div>
        <div className="flex justify-center lg:justify-end">
          <ExampleTile meme={meme} />
        </div>
      </div>
    </section>
  )
}
