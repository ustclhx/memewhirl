import type { ComponentProps } from 'react'
import { cn } from '../lib/utils.ts'

/**
 * 带标签的原生滑块：方向键、Home/End、触摸都由浏览器提供；读屏读 `valueText`（如「Love · 57%」）。
 * 触屏整条高 44 便于拖动，滑块颜色取强调色 token。
 */
export function RangeSlider({
  label,
  valueText,
  className,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'aria-label' | 'aria-valuetext'> & {
  label: string
  valueText: string
}) {
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={valueText}
      className={cn(
        'h-11 w-full cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
