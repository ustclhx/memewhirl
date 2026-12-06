import { createFileRoute, notFound } from '@tanstack/react-router'
import { legacyCreationNotFound } from '@web/features/memes/legacy-creation.ts'

export const Route = createFileRoute('/app/$slug/media/new')({
  server: { handlers: { GET: legacyCreationNotFound, HEAD: legacyCreationNotFound } },
  beforeLoad: () => {
    throw notFound()
  },
})
