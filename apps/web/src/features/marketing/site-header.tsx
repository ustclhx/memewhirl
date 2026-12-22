import { Button, cn } from '@memewhirl/ui'
import { Menu, X } from '@memewhirl/ui/icons'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { m } from '../../paraglide/messages.js'
import { templateConfig } from '../../server/template-config.ts'
import { signedInHint } from '../i18n/home-locale.ts'
import { getMemeAccount, type MemeAccount } from '../memes/account.functions.ts'
import { onAccount } from '../memes/account-events.ts'
import { landingMemes } from '../memes/config.ts'
import { OBSESSION_PATH } from '../obsession/seo.ts'
import { site } from './site.ts'

// 触屏上链接自身上下内边距撑到 44（20 + 12 × 2），文字与左右间距不变；鼠标设备不变（add-ui-touch-targets 5.8）
// 主题背景立即换色，导航文字也同步切换以保持对比度。
const navLink = 'font-semibold text-body hover:text-muted-foreground pointer-coarse:py-3'
// 菜单里的链接整行可点、行高 44
const menuLink = 'flex h-11 items-center rounded-lg px-3 font-semibold text-body hover:bg-hover'

// 注册赠送只在积分开启且配置了数额时提示；数额读模板配置，与发放一致
const signupBonus = templateConfig.credits.enabled ? templateConfig.billing.signupBonusCredits : 0

// 「我的视频」进工作室作品页；关掉工作室插件时该路由不存在，改进应用首页。
// 断言成核心路由 /app/$slug：两者参数相同，去掉插件时类型检查也能通过（check:without-plugins）。
const myVideosTo = (
  templateConfig.plugins.studio ? '/app/$slug/studio/works' : '/app/$slug'
) as '/app/$slug'

/**
 * 已登录访客的积分与个人空间：只在客户端有登录信号（home-locale.ts）时读取，
 * 匿名访客和爬虫不触发查库，预渲染页面保持静态（Neon 成本基线）。
 */
export function useHeaderAccount(): MemeAccount | null {
  const [account, setAccount] = useState<MemeAccount | null>(null)
  useEffect(() => onAccount(setAccount), [])
  useEffect(() => {
    if (!signedInHint()) return
    let active = true
    getMemeAccount()
      .then((value) => {
        if (active) setAccount(value)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  return account
}

function navItems() {
  return [
    // 导航按梗配置生成：加梗只改配置；预置动作没有自己的页面，不进导航
    ...landingMemes.map((meme) => ({
      key: meme.id,
      label: m.memes_nav_label({ name: meme.name }),
      link: { to: '/$memeSlug' as const, params: { memeSlug: meme.slug } },
    })),
    // 免费滑块动画页：不预加载，悬停或触碰导航时不提前拉取它的画布与导出代码
    {
      key: 'obsession',
      label: m.obsession_nav_label(),
      link: { to: OBSESSION_PATH, preload: false as const },
    },
  ]
}

/** 积分标签：未登录写注册赠送，已登录写余额；黄绿底黑字（规格第 2 节「标签底」） */
function CreditsPill({ account }: { account: MemeAccount | null }) {
  const pill =
    'inline-flex h-8 items-center rounded-full bg-lime px-3 font-semibold text-caption text-lime-foreground pointer-coarse:h-11'
  if (account)
    return (
      <Link to="/pricing" className={pill}>
        {m.memes_credits_pill({ count: account.balance })}
      </Link>
    )
  if (signupBonus <= 0) return null
  return (
    <Link to="/register" className={pill}>
      {m.memes_credits_pill_free({ count: signupBonus })}
    </Link>
  )
}

function AccountButton({
  account,
  className,
}: {
  account: MemeAccount | null
  className?: string
}) {
  return (
    <Button
      asChild
      variant="outline"
      className={cn('h-11 rounded-full px-6 font-semibold transition-none', className)}
    >
      {account ? (
        <Link to={myVideosTo} params={{ slug: account.workspaceSlug }}>
          {m.memes_my_videos()}
        </Link>
      ) : (
        <Link to="/login">{m.marketing_nav_sign_in()}</Link>
      )}
    </Button>
  )
}

// data-link-zone="nav"：链接图检查（scripts/check-links.mjs）据此把页头当作导航层，登录等入口不算正文链接
export function SiteHeader() {
  const account = useHeaderAccount()
  const menu = useRef<HTMLDetailsElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => {
    if (menu.current) menu.current.open = false
  }
  const items = navItems()
  return (
    <header data-link-zone="nav" className="relative border-b">
      <div className="mx-auto flex h-16 box-content max-w-7xl items-center gap-6 px-4 md:h-20 md:px-8 lg:px-16">
        <Link to="/" className="font-display text-heading-lg uppercase">
          {site.name}
        </Link>
        <nav
          aria-label={m.marketing_nav_label()}
          className="hidden flex-1 items-center justify-center gap-8 lg:flex"
        >
          {items.map((item) => (
            <Link key={item.key} {...item.link} className={navLink}>
              {item.label}
            </Link>
          ))}
          {templateConfig.billing.enabled && (
            <Link to="/pricing" className={navLink}>
              {m.marketing_nav_pricing()}
            </Link>
          )}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-3 lg:ml-0">
          <CreditsPill account={account} />
          <AccountButton account={account} className="hidden lg:inline-flex" />
          {/* 手机菜单：原生 details，不为营销页加载弹层与动效脚本 */}
          <details
            ref={menu}
            className="group lg:hidden"
            onToggle={(event) => setMenuOpen(event.currentTarget.open)}
            onKeyDown={(event) => {
              // Esc 收起菜单，焦点还给菜单按钮
              if (event.key !== 'Escape' || !event.currentTarget.open) return
              event.currentTarget.open = false
              event.currentTarget.querySelector('summary')?.focus()
            }}
          >
            <summary
              aria-label={menuOpen ? m.memes_menu_close() : m.memes_menu_open()}
              className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full border border-control-border marker:hidden [&::-webkit-details-marker]:hidden"
            >
              {menuOpen ? (
                <X aria-hidden="true" className="size-5" />
              ) : (
                <Menu aria-hidden="true" className="size-5" />
              )}
            </summary>
            {/* 遮住页头以下的页面，点遮罩收起菜单；菜单面板在它之后渲染，叠在上面 */}
            <div
              aria-hidden="true"
              data-testid="menu-scrim"
              className="absolute inset-x-0 top-full z-(--z-popover) h-dvh bg-scrim"
              onClick={closeMenu}
            />
            <div className="absolute inset-x-0 top-full z-(--z-popover) border-b bg-background px-4 py-4 shadow-surface-2">
              <nav aria-label={m.memes_menu_title()} className="grid gap-1">
                {items.map((item) => (
                  <Link key={item.key} {...item.link} className={menuLink} onClick={closeMenu}>
                    {item.label}
                  </Link>
                ))}
                {templateConfig.billing.enabled && (
                  <Link to="/pricing" className={menuLink} onClick={closeMenu}>
                    {m.marketing_nav_pricing()}
                  </Link>
                )}
              </nav>
              <AccountButton account={account} className="mt-4 w-full" />
            </div>
          </details>
        </div>
      </div>
    </header>
  )
}
