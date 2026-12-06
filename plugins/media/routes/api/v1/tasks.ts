import { AppError } from '@memewhirl/shared'
import { createFileRoute } from '@tanstack/react-router'
import { apiError } from '@web/features/api-keys/completions.ts'

const notFound = () => apiError(new AppError('NOT_FOUND', 'Not found', { status: 404 }))

export const Route = createFileRoute('/api/v1/tasks')({
  server: {
    handlers: {
      POST: notFound,
      GET: notFound,
      HEAD: notFound,
      PUT: notFound,
      PATCH: notFound,
      DELETE: notFound,
      OPTIONS: notFound,
    },
  },
})
