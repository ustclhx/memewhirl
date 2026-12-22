import { Link } from '@tanstack/react-router'
import { Fragment } from 'react'
import { m } from '../../paraglide/messages.js'
import { KLING_COST_PATH } from '../kling-cost/seo.ts'
import { OBSESSION_PATH } from '../obsession/seo.ts'
import { SiteSettings } from '../theme/site-settings.tsx'

const footerLink = 'underline underline-offset-4 hover:text-foreground pointer-coarse:py-3'

/**
 * 页脚（视觉规格第 5 节）：一句示例说明，加条款、隐私、退款与版权和肖像投诉链接。
 * 主题切换随页脚滚动。页脚按悬浮 AI 入口的高度留白，滚到底时仍可使用所有控件。
 * data-link-zone="nav"：链接图检查把页脚当作导航层，并只在此区域统计页脚链接数（seo-internal-linking）。
 */
export function SiteFooter() {
  const links = [
    <Link key="obsession" to={OBSESSION_PATH} preload={false} className={footerLink}>
      {m.obsession_nav_label()}
    </Link>,
    <Link key="kling-cost" to={KLING_COST_PATH} preload={false} className={footerLink}>
      {m.kling_cost_nav_label()}
    </Link>,
    <Link key="terms" to="/legal/$slug" params={{ slug: 'terms' }} className={footerLink}>
      {m.memes_footer_terms()}
    </Link>,
    <Link key="privacy" to="/legal/$slug" params={{ slug: 'privacy' }} className={footerLink}>
      {m.memes_footer_privacy()}
    </Link>,
    <Link key="refund" to="/legal/$slug" params={{ slug: 'refund' }} className={footerLink}>
      {m.memes_footer_refund()}
    </Link>,
    <Link key="report" to="/report" className={footerLink}>
      {m.memes_footer_report()}
    </Link>,
  ]
  return (
    <footer data-site-footer data-link-zone="nav" className="border-t pb-floating-stack">
      <div className="mx-auto flex box-content max-w-7xl flex-col gap-3 px-4 py-8 text-caption text-muted-foreground md:flex-row md:items-center md:justify-between md:px-8 lg:px-16">
        <p>{m.memes_footer_note()}</p>
        <p className="flex flex-wrap items-center gap-x-2">
          {links.map((link, index) => (
            <Fragment key={link.key}>
              {index > 0 && <span aria-hidden="true">·</span>}
              {link}
            </Fragment>
          ))}
        </p>
        <SiteSettings className="border-t pt-4 md:shrink-0 md:border-0 md:pt-0 print:hidden" />
      </div>
    </footer>
  )
}
