import { createFileRoute, notFound } from '@tanstack/react-router'
import { TopbarPageTitle } from '../../../features/app-shell/bar.tsx'
import { documentTitle } from '../../../features/seo/document-title.ts'
import { WorkspaceSettings } from '../../../features/workspace/components.tsx'
import { getWorkspacePage } from '../../../features/workspace/workspace.functions.ts'
import { m } from '../../../paraglide/messages.js'
import { templateConfig } from '../../../server/template-config.ts'

export const Route = createFileRoute('/app/$slug/settings')({
  beforeLoad: async ({ params }) => {
    if (!templateConfig.tenancy.multiTenant) throw notFound()
    return { workspacePage: await getWorkspacePage({ data: { slug: params.slug } }) }
  },
  loader: ({ context }) => context.workspacePage,
  staleTime: 0,
  // 与入口、页内标题同名；不写时沿用上级路由的「账户名 · 账户」，和本人那页分不清
  head: () => ({ meta: [{ title: documentTitle(m.app_workspace_settings()) }] }),
  component: WorkspaceSettingsPage,
})

function WorkspaceSettingsPage() {
  const page = Route.useLoaderData()
  return (
    <>
      {/* 与 API Keys 页标题同位置、同间距（gap-6） */}
      <TopbarPageTitle className="mb-6">{m.app_workspace_settings()}</TopbarPageTitle>
      <WorkspaceSettings page={page} />
      {!page.workspace.isPersonal && !page.readOnly && page.role === 'owner' ? (
        <a className="text-destructive underline" href={`/app/${page.workspace.slug}/delete`}>
          {m.account_deletion_heading_workspace()}
        </a>
      ) : null}
    </>
  )
}
