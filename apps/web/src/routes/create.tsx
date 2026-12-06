import { createFileRoute } from '@tanstack/react-router'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { findMeme } from '../features/memes/config.ts'
import { CreatePage } from '../features/memes/ui/create-page.tsx'
import { compactSearch, optionalUuid } from '../features/routing/search.ts'
import { documentTitle } from '../features/seo/document-title.ts'
import { m } from '../paraglide/messages.js'

// 生成页（design D10）：未登录也能看；任务 id 放在地址里，刷新后接着显示进度。
// 页面依赖登录状态与任务，不预渲染、不进站点地图（各梗的落地页才是收录入口）。
export const Route = createFileRoute('/create')({
  validateSearch: (search: Record<string, unknown>) =>
    compactSearch({
      meme: typeof search.meme === 'string' ? findMeme(search.meme)?.id : undefined,
      task: optionalUuid(search.task),
    }),
  head: () => ({
    meta: [
      { title: documentTitle(m.memes_create_title()) },
      { name: 'description', content: m.memes_create_meta() },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: CreateRoute,
})

function CreateRoute() {
  const { meme, task } = Route.useSearch()
  return (
    <MarketingShell>
      <CreatePage memeId={meme} taskId={task} />
    </MarketingShell>
  )
}
