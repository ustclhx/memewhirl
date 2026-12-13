import { LayoutGrid } from '@memewhirl/ui/icons'
import { createServerOnlyFn } from '@tanstack/react-start'
import type { WebPluginModule } from '@web/features/plugins/contract.ts'
import { m } from '@web/paraglide/messages.js'
import { templateConfig } from '@web/server/template-config.ts'
import { enabledStudioKinds, isStudioGalleryEnabled } from '../kinds.ts'
import { studioWorksList, studioWorksModerate } from './admin-mcp-tools.ts'
import {
  countStudioAwaitingReview,
  countStudioAwaitingReviewUnassigned,
  countStudioOpenReports,
  countStudioOpenReportsUnassigned,
} from './admin-pending.ts'

// 没有启用的媒体模式时隐藏作品入口。
const studio = () => enabledStudioKinds(templateConfig).length > 0

// 作品审核是插件新建的后台栏目：先登记 id，adminSections 与 adminNav 才能写它
declare module '@web/features/plugins/contract.ts' {
  interface AdminPluginSections {
    review: true
  }
}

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
  // 后台「作品审核」栏目（admin-charts-console 决策 6），位于订单与退款之后、模型之前；
  // 菜单名按后台文案键登记，由服务端按后台语言取字，本入口进公开页脚本，不导入后台文案
  adminSections: [{ id: 'review', label: 'studio_admin_nav', order: 40 }],
  adminNav: [
    // 后台作品审核（add-media-studio 任务 7.2）：数量 = 待审核 + 已隐藏（design 决策 8），
    // 读取入口按需 import()，不进后台入口包的水合闭包
    {
      section: 'review',
      to: '/admin/studio',
      search: { offset: 0 },
      label: 'studio_admin_nav',
      count: () => import('./admin-count.ts').then(({ studioAdminCount }) => studioAdminCount()),
    },
    // MemeWhirl 的版权与内容投诉（核心页面 /admin/takedown-reports）与作品审核同属一个栏目，排在作品审核之后
    {
      section: 'review',
      to: '/admin/takedown-reports',
      search: { status: 'open', offset: 0 },
      label: 'admin_takedown_title',
      order: 110,
    },
  ],
  // 后台概况「待处理」（admin-charts-console 任务 1.4），名称与位置按概况设计稿
  adminPending: [
    {
      id: 'studio-review',
      label: 'studio_admin_pending_review',
      order: 30,
      to: '/admin/studio',
      search: { offset: 0 },
      scope: 'site',
      visible: studio,
      count: countStudioAwaitingReview,
      countUnassigned: countStudioAwaitingReviewUnassigned,
    },
    {
      id: 'studio-reports',
      label: 'studio_admin_pending_reports',
      order: 20,
      to: '/admin/studio',
      search: { offset: 0, queue: 'reported' },
      scope: 'site',
      visible: studio,
      count: countStudioOpenReports,
      countUnassigned: countStudioOpenReportsUnassigned,
    },
  ],
} satisfies WebPluginModule

export const adminMcpTools = createServerOnlyFn(() => ({
  'studio.works.list': studioWorksList,
  'studio.works.moderate': studioWorksModerate,
}))
