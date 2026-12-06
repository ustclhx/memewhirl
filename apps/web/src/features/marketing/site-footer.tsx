import { cn } from '@memewhirl/ui'
import { Link } from '@tanstack/react-router'
import { Fragment } from 'react'
import { m } from '../../paraglide/messages.js'
import { SiteSettings } from '../theme/site-settings.tsx'

const footerLink = 'underline underline-offset-4 hover:text-foreground pointer-coarse:py-3'

/**
 * 页脚（视觉规格第 5 节）：一句示例说明，加条款、隐私、退款与版权和肖像投诉链接。
 * 桌面页脚底部按右下浮动组的实际高度留白（浮动主题切换、悬浮 AI 入口），滚到底时页脚内容在浮动组之上。
 * 手机端语言与主题设置行放在页脚里（设计稿 docs/design-system/prototypes/mobile-footer-controls）。
 * data-link-zone="nav"：链接图检查把页脚当作导航层，并只在此区域统计页脚链接数（seo-internal-linking）。
 */
export function SiteFooter() {
  const links = [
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
    <footer
      data-site-footer
      data-link-zone="nav"
      // 桌面右下角常驻浮动的主题切换也会盖住页脚右端链接：始终按浮动组高度留白（没有浮动控件时只留 16px）
      className={cn('border-t pb-24 md:pb-floating-stack')}
    >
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
      </div>
      <div className="mx-auto box-content max-w-7xl px-4 md:hidden print:hidden">
        <SiteSettings className="border-t py-4" />
      </div>
    </footer>
  )
}
