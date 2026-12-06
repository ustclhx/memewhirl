import { createFileRoute, notFound } from '@tanstack/react-router'
import { MarketingShell } from '../../features/marketing/marketing-shell.tsx'
import {
  CREATE_PREVIEW_STATES,
  CreatePreview,
  type CreatePreviewState,
} from '../../features/memes/ui/create-preview.tsx'
import { documentTitle } from '../../features/seo/document-title.ts'
import { getUiPreviewEnabled } from '../../features/ui-preview/ui-preview.functions.ts'

// 生成页状态走查（tasks 5.6 设计师看图）：与 /dev/ui 同一开关，只在 UI_PREVIEW=true 时开放，noindex
export const Route = createFileRoute('/dev/create-states')({
  validateSearch: (search: Record<string, unknown>): { state?: CreatePreviewState } =>
    CREATE_PREVIEW_STATES.includes(search.state as CreatePreviewState)
      ? { state: search.state as CreatePreviewState }
      : {},
  beforeLoad: async () => {
    if (!(await getUiPreviewEnabled())) throw notFound()
  },
  head: () => ({
    meta: [
      { title: documentTitle('Create states') },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: CreateStatesRoute,
})

function CreateStatesRoute() {
  const { state = 'empty' } = Route.useSearch()
  return (
    <MarketingShell>
      <CreatePreview key={state} state={state} />
    </MarketingShell>
  )
}
