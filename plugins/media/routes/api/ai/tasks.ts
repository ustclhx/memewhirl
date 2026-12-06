import { createFileRoute } from '@tanstack/react-router'
import { getAiHttpDeps } from '@web/features/ai/runtime.ts'
import { legacyCreationNotFound } from '@web/features/memes/legacy-creation.ts'
import { templateConfig } from '@web/server/template-config.ts'
import { handleMediaList } from '../../../src/web/media-tasks.ts'

function deps() {
  return getAiHttpDeps()
}

export const Route = createFileRoute('/api/ai/tasks')({
  server: {
    handlers: {
      POST: legacyCreationNotFound,
      GET: ({ request }) => {
        if (!templateConfig.billing.enabled) return new Response('Not Found', { status: 404 })
        return handleMediaList(request, deps())
      },
    },
  },
})
