import { cn } from '@memewhirl/ui'
import { useEffect, useRef } from 'react'
import { m } from '../../../paraglide/messages.js'
import type { MemePublic } from '../types.ts'

/** 视频与缩略图上的「AI GENERATED」标注（规格第 2 节 --scrim 底、白字；第 5 节示例视频必须带） */
export function AiBadge({ className, small = false }: { className?: string; small?: boolean }) {
  return (
    <span
      className={cn(
        'pointer-events-none rounded-xs bg-scrim font-bold text-stage-foreground tracking-wider',
        small ? 'px-1 py-0.5 text-badge-sm' : 'px-2 py-0.5 text-micro',
        className,
      )}
    >
      {m.memes_ai_generated()}
    </span>
  )
}

/** 黄绿标签里的短词（梗名）：Anton，不小于 14px */
export function MemeTag({ children, className }: { children: string; className?: string }) {
  return (
    <span
      className={cn(
        'rounded-full bg-lime px-3 py-1 font-display text-lime-foreground text-title uppercase',
        className,
      )}
    >
      {children}
    </span>
  )
}

/** 示例封面与视频使用同一原始比例，舞台、首页和落地页共用。 */
export function ExampleTile({
  meme,
  featured = false,
  compact = false,
  className,
}: {
  meme: MemePublic
  featured?: boolean
  /** 首页首屏叠放的小卡：标注小一号、贴边 6；手机上不显示梗名标签 */
  compact?: boolean
  className?: string
}) {
  const { video, poster, width, height } = meme.example
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-border bg-card',
        featured && 'outline-3 outline-lime outline-offset-4',
        width > height ? 'w-full max-w-xl' : 'w-56 max-w-full md:w-72',
        className,
      )}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <ExampleVideo
        key={video}
        src={video}
        poster={poster}
        label={m.memes_example_label({ name: meme.name })}
      />
      <AiBadge
        small={compact}
        className={compact ? 'absolute top-1.5 right-1.5' : 'absolute top-3 right-3'}
      />
      {/* 首页手机首屏的小卡只留 AI 标注，梗名在下方 Pick a meme 里有；桌面两个都留 */}
      <MemeTag className={cn('absolute bottom-3 left-3', compact && 'max-md:hidden')}>
        {meme.name}
      </MemeTag>
    </div>
  )
}

/**
 * 示例视频：静音循环、行内播放，首帧前显示封面。尊重「减少动态效果」：系统开启时只显示封面不自动播放。
 * 不写 autoPlay 属性，水合后按系统设置决定是否播放，避免减少动态效果的访客先看到一段动画。
 */
function ExampleVideo({ src, poster, label }: { src: string; poster: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      if (reduce.matches) video.pause()
      else void video.play().catch(() => {})
    }
    sync()
    reduce.addEventListener('change', sync)
    return () => reduce.removeEventListener('change', sync)
  }, [])
  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      muted
      loop
      playsInline
      preload="metadata"
      aria-label={label}
      className="absolute inset-0 size-full object-cover"
    />
  )
}
