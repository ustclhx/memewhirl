import { BrandButton } from '@memewhirl/ui/project'
import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { templateConfig } from '../../../server/template-config.ts'

// 注册赠送只在积分开启且配置了数额时提示；数额读模板配置，文案与发放始终一致
const signupBonus = templateConfig.credits.enabled ? templateConfig.billing.signupBonusCredits : 0

export function Hero() {
  return (
    <section className="py-24">
      <div className="mx-auto grid max-w-4xl justify-items-center gap-6 px-4 text-center md:px-8">
        {/* 品牌标题：Anton 400 大写（规格第 3 节），字号用 brand.css 的 poster 档 */}
        <h1 className="font-display text-poster uppercase md:text-poster-xl">
          {m.marketing_hero_title()}
        </h1>
        <p data-testid="tagline" className="text-heading text-muted-foreground">
          {m.marketing_hero_subtitle()}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <BrandButton asChild>
            <Link to="/register" data-link-zone="action">
              {m.marketing_hero_cta_primary()}
            </Link>
          </BrandButton>
          {/* 规格第 5 节：次要入口是文字链接，不做第二个按钮 */}
          <a
            href="#steps"
            className="px-4 py-3 font-semibold text-body underline-offset-4 hover:underline"
          >
            {m.marketing_hero_cta_secondary()}
          </a>
        </div>
        {signupBonus > 0 && (
          <p className="text-body text-muted-foreground">
            {m.marketing_hero_bonus({ count: signupBonus })}
          </p>
        )}
      </div>
    </section>
  )
}
