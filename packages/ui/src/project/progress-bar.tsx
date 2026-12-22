import { cn } from '../lib/utils.ts'

/**
 * 进度条：role="progressbar" 带当前值，读屏可读出 `label` 与百分比（或 `valueText`）。
 * 不依赖动效库，营销页可直接使用。
 */
export function ProgressBar({
  value,
  label,
  valueText,
  className,
}: {
  /** 0–100 */
  value: number
  label: string
  valueText?: string
  className?: string
}) {
  const percent = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={valueText ?? `${percent}%`}
      className={cn('h-3 overflow-hidden rounded-full bg-muted', className)}
    >
      <div className="h-full rounded-full bg-foreground" style={{ width: `${percent}%` }} />
    </div>
  )
}
