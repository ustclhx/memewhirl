import { Check } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useRef } from 'react'
import { Button } from '../components/button.tsx'
import { cn } from '../lib/utils.ts'

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  /** 图片或图标；tile 样式下显示在名称上方 */
  media?: ReactNode
}

/**
 * 单选组（radiogroup）：方向键在选项间移动并选中，Tab 只停在选中项。不依赖动效库，营销页可直接使用。
 * - pill：胶囊按钮，高 44，选中正文色实心反白、其余描边
 * - tile：带图的方块（头像、图标），选中加深描边与勾；`showLabel` 为假时名称只给读屏
 */
export function ChoiceGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  variant = 'pill',
  showLabel = true,
  className,
  tileClassName,
  labelClassName,
}: {
  label: string
  options: readonly ChoiceOption<T>[]
  value: T
  onChange: (value: T) => void
  variant?: 'pill' | 'tile'
  showLabel?: boolean
  className?: string
  /** tile 样式的额外类名（如手机上压缩内边距） */
  tileClassName?: string
  /** tile 名称的额外类名（如 `max-md:sr-only`：手机上名称只给读屏） */
  labelClassName?: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const move = (event: KeyboardEvent, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const next = (index + step + options.length) % options.length
    const option = options[next]
    if (!option) return
    onChange(option.value)
    refs.current[next]?.focus()
  }
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid gap-2', className)}>
      {options.map((option, index) => {
        const selected = option.value === value
        const common = {
          ref: (element: HTMLButtonElement | null) => {
            refs.current[index] = element
          },
          type: 'button' as const,
          role: 'radio',
          'aria-checked': selected,
          tabIndex: selected ? 0 : -1,
          onClick: () => onChange(option.value),
          onKeyDown: (event: KeyboardEvent) => move(event, index),
        }
        if (variant === 'pill')
          return (
            <Button
              key={option.value}
              {...common}
              variant="outline"
              size="lg"
              // 选中为正文色实心反白（浅色黑底米白字、深色米白底黑字），不与主操作的强调色混同
              className={cn(
                'h-11 w-full',
                selected &&
                  'border-foreground bg-foreground text-background hover:bg-foreground hover:text-background',
              )}
            >
              {option.label}
            </Button>
          )
        return (
          <button
            key={option.value}
            {...common}
            aria-label={showLabel ? undefined : option.label}
            title={showLabel ? undefined : option.label}
            className={cn(
              'relative grid min-h-11 w-full justify-items-center gap-1 rounded-lg border bg-card p-2 font-semibold text-caption outline-none transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring)',
              selected && 'border-2 border-foreground bg-hover',
              tileClassName,
            )}
          >
            {option.media}
            {showLabel && <span className={labelClassName}>{option.label}</span>}
            {selected && (
              <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-foreground text-background">
                <Check aria-hidden="true" className="size-3" />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
