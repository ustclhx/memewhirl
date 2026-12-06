import { cn } from '@memewhirl/ui'
import { templateConfig } from '../../server/template-config.ts'
import { LanguageControls } from '../i18n/language-controls.tsx'
import { ThemeToggle } from './theme-toggle.tsx'

/** 页脚设置行。两端都显示主题切换，手机端附带语言切换。 */
export function SiteSettings({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3', className)}>
      {templateConfig.i18n.enabled && (
        <div className="md:hidden">
          <LanguageControls placement="bare" />
        </div>
      )}
      <ThemeToggle className="md:ml-auto" />
    </div>
  )
}
