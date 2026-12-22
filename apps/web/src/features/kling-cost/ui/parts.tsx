import { cn } from '@memewhirl/ui'
import { ArrowUpRight } from '@memewhirl/ui/project'
import { type ReactNode, useEffect, useState } from 'react'
import { m } from '../../../paraglide/messages.js'
import { nextRefresh } from '../calculate.ts'
import { RATES, type RateRow } from '../rates.ts'

/** 本页正文宽 1152（设计稿），比梗页的 1280 窄 */
export const container = 'mx-auto box-content max-w-6xl px-4 md:px-8'

/** 链接文案末尾的「↗」换成图标：部分手机会把这个字符显示成彩色表情 */
export const withoutArrow = (text: string) => text.replace(/\s*↗$/, '')

/** 到来源平台的外链：不传递权重、不带推广参数 */
export function SourceLink({
  href,
  platform,
  className,
}: {
  href: string
  platform: string
  className?: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="nofollow noopener"
      className={cn(
        'inline-flex items-center gap-1 rounded-sm font-semibold text-body text-primary-text underline underline-offset-4 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) pointer-coarse:min-h-11',
        className,
      )}
    >
      {withoutArrow(m.kling_cost_compare_source_link({ platform }))}
      <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
    </a>
  )
}

export function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string
  title: string
  intro?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 py-8 md:py-12">
      <div className={`${container} grid gap-6 md:gap-8`}>
        <div className="grid gap-3">
          <h2
            id={`${id}-title`}
            className="text-balance font-display text-poster-md uppercase md:text-poster-lg"
          >
            {title}
          </h2>
          {intro}
        </div>
        {children}
      </div>
    </section>
  )
}

/**
 * 当前时间；服务端输出与水合时为 null，挂载后取浏览器时间。
 * 静态页因此只写核对日，复核提示与限时价由浏览器按实际时间判断。传入费率时在限时价截止时刻重取；
 * 后台标签页的定时器会被浏览器推迟，恢复可见时立即重取。`rates` 要传固定引用。
 */
export function useNow(rates: readonly RateRow[] = RATES): number | null {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const current = Date.now()
      setNow(current)
      timer = setTimeout(refresh, nextRefresh(rates, current))
    }
    const resume = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    refresh()
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [rates])
  return now
}
