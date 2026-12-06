import type { ComponentProps } from 'react'
import { Button } from '../components/button.tsx'
import { cn } from '../lib/utils.ts'

/**
 * 品牌主行动按钮（视觉规格第 4 节「触屏：主按钮高 56」）：首屏与页尾的主行动用它。
 * 模板按钮最高 40（触屏 44），胶囊形状的圆角固定 20px；这里在 lg 尺寸上把高度提到 56（鼠标与触屏一致）、
 * 圆角取全圆保持胶囊，文字按规格用半粗。颜色、描边、焦点环与按压反馈沿用模板按钮的 variant。
 */
export function BrandButton({ className, ...props }: Omit<ComponentProps<typeof Button>, 'size'>) {
  return (
    <Button
      size="lg"
      className={cn(
        'h-14 rounded-full px-8 font-semibold text-title pointer-coarse:h-14',
        className,
      )}
      {...props}
    />
  )
}
