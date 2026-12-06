import { LayoutGrid } from '@memewhirl/ui/icons'
import { createServerOnlyFn } from '@tanstack/react-start'
import type { WebPluginModule } from '@web/features/plugins/contract.ts'
import { m } from '@web/paraglide/messages.js'
import { templateConfig } from '@web/server/template-config.ts'
import { enabledStudioKinds, isStudioGalleryEnabled } from '../kinds.ts'
import { studioWorksList, studioWorksModerate } from './admin-mcp-tools.ts'

// 没有启用的媒体模式时隐藏作品入口。
const studio = () => enabledStudioKinds(templateConfig).length > 0

export default {
  studioTakedown: createServerOnlyFn(() => import('./takedown.server.ts')),
  appNav: [
    {
      group: 'content',
      items: [
        {
          id: 'studio-works',
          label: m.studio_my_works,
          icon: LayoutGrid,
          to: '/app/$slug/studio/works',
          order: 5,
          topbarOrder: 5,
          visible: studio,
        },
      ],
    },
  ],
  get sitemaps() {
    return isStudioGalleryEnabled(templateConfig) ? ['/sitemap-gallery.xml'] : []
  },
  adminNav: [
    // 后台作品审核（add-media-studio 任务 7.2）：数量 = 待审核 + 已隐藏（design 决策 8），
    // 读取入口按需 import()，不进后台入口包的水合闭包
    {
      group: 'operations',
      to: '/admin/studio',
      search: { offset: 0 },
      label: m.studio_admin_nav,
      order: 80,
      count: () =>
        import('./moderation.functions.ts').then(({ getAdminStudioWorkCount }) =>
          getAdminStudioWorkCount(),
        ),
    },
  ],
} satisfies WebPluginModule

export const adminMcpTools = createServerOnlyFn(() => ({
  'studio.works.list': studioWorksList,
  'studio.works.moderate': studioWorksModerate,
}))
