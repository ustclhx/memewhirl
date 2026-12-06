import { createFileRoute } from '@tanstack/react-router'
import { legacyCreationNotFound } from '@web/features/memes/legacy-creation.ts'

export const Route = createFileRoute('/gallery/remix/$slug')({
  server: { handlers: { GET: legacyCreationNotFound, HEAD: legacyCreationNotFound } },
})
