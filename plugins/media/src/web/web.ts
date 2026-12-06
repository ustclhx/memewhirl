import { ListChecks } from '@memewhirl/ui/icons'
import { createServerOnlyFn } from '@tanstack/react-start'
import type { WebPluginModule } from '@web/features/plugins/contract.ts'
import { m } from '@web/paraglide/messages.js'
import { templateConfig } from '@web/server/template-config.ts'
import { mediaTask } from './admin-mcp-tools.ts'
import { submitMemeMedia } from './meme.server.ts'

const media = () => templateConfig.ai.image || templateConfig.ai.video

/** 管理员 MCP 工具（docs/admin-mcp.md）：只读的任务尝试记录。 */
export const adminMcpTools = createServerOnlyFn(() => ({
  'media.task': mediaTask,
}))

export default {
  submitMemeMedia: createServerOnlyFn(submitMemeMedia),
  appNav: [
    {
      group: 'content',
      items: [
        {
          id: 'media-tasks',
          label: m.media_tasks_title,
          icon: ListChecks,
          to: '/app/$slug/tasks',
          order: 10,
          topbarOrder: 10,
          visible: media,
        },
      ],
    },
  ],
} satisfies WebPluginModule
