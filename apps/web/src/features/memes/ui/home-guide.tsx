import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { KlingCostHomeLink } from '../../kling-cost/ui/home-link.tsx'
import { ObsessionHomeLink } from '../../obsession/ui/home-link.tsx'
import { memes } from '../config.ts'
import { FaqList, GuideSection, InfoCards, TipLists } from './guide.tsx'
import { homeFaq } from './home.tsx'

/** 首页「Photo tips」里每个梗要什么样的图，一句话；新梗在这里补一条（pages.test 检查每个梗都有） */
export const pictureTips: Readonly<Record<string, () => string>> = {
  dance: m.memes_picture_tip_dance,
  hug: m.memes_picture_tip_hug,
  sway: m.memes_picture_tip_sway,
  headbop: m.memes_picture_tip_headbop,
  'fashion-show': m.memes_picture_tip_fashion_show,
}

// 首页首屏与「How it works」之后的说明区块。首页各节之间统一 96：
// 第一节紧接「How it works」的下边距，不再加上边距；最后一节在桌面留出页脚前的下边距。

export function HomeGuide() {
  return (
    <>
      <GuideSection
        id="photo-tips"
        title={m.memes_tips_title()}
        intro={m.memes_home_tips_intro()}
        className="pb-12"
      >
        <InfoCards
          items={memes.flatMap((meme) => {
            const tip = pictureTips[meme.id]
            return tip ? [{ title: meme.name, text: tip() }] : []
          })}
        />
        <TipLists
          good={[
            m.memes_home_tips_good_1(),
            m.memes_home_tips_good_2(),
            m.memes_home_tips_good_3(),
            m.memes_home_tips_good_4(),
            m.memes_home_tips_good_5(),
          ]}
          avoid={[
            m.memes_home_tips_avoid_1(),
            m.memes_home_tips_avoid_2(),
            m.memes_home_tips_avoid_3(),
            m.memes_home_tips_avoid_4(),
          ]}
        />
      </GuideSection>
      <GuideSection id="flow" title={m.memes_home_flow_title()} className="py-12">
        <InfoCards
          items={[
            { title: m.memes_home_flow_check_title(), text: m.memes_home_flow_check_text() },
            { title: m.memes_home_flow_wait_title(), text: m.memes_home_flow_wait_text() },
            { title: m.memes_home_flow_fail_title(), text: m.memes_home_flow_fail_text() },
            { title: m.memes_home_flow_ready_title(), text: m.memes_home_flow_ready_text() },
          ]}
        />
      </GuideSection>
      <GuideSection id="rules" title={m.memes_home_rules_title()} className="py-12">
        <div className="grid max-w-3xl justify-items-start gap-4 text-body text-muted-foreground">
          <p>{m.memes_home_rules_allowed()}</p>
          <p>{m.memes_home_rules_blocked()}</p>
          <Link
            to="/legal/$slug"
            params={{ slug: 'terms' }}
            className="font-semibold text-foreground underline underline-offset-4 hover:text-muted-foreground"
          >
            {m.memes_home_rules_terms()}
          </Link>
        </div>
      </GuideSection>
      <GuideSection id="ideas" title={m.memes_home_ideas_title()} className="py-12">
        <InfoCards
          items={[
            { title: m.memes_home_ideas_chat_title(), text: m.memes_home_ideas_chat_text() },
            {
              title: m.memes_home_ideas_greeting_title(),
              text: m.memes_home_ideas_greeting_text(),
            },
            { title: m.memes_home_ideas_art_title(), text: m.memes_home_ideas_art_text() },
            { title: m.memes_home_ideas_sound_title(), text: m.memes_home_ideas_sound_text() },
          ]}
        />
        <div className="grid gap-3">
          <ObsessionHomeLink />
          <KlingCostHomeLink />
        </div>
      </GuideSection>
      <GuideSection id="faq" title={m.memes_landing_faq()} className="py-12 md:pb-24">
        <FaqList items={homeFaq()} />
      </GuideSection>
    </>
  )
}
