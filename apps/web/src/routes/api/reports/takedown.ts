import { createFileRoute } from '@tanstack/react-router'
import { handleTakedownReport } from '../../../features/reports/http.ts'

export const Route = createFileRoute('/api/reports/takedown')({
  server: { handlers: { POST: ({ request }) => handleTakedownReport(request) } },
})
