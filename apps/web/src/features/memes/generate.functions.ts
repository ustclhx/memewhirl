import { AppError, toErrorResponse } from '@memewhirl/shared'
import { createServerFn } from '@tanstack/react-start'
import { setResponseStatus } from '@tanstack/react-start/server'
import { z } from 'zod'
import plugins from '../../plugins.gen.ts'
import { withRealSession } from '../../server/middleware.ts'
import { getWebRuntime, pluginUnavailable } from '../../server/runtime.ts'
import {
  memeConsentInput,
  readMemeConsent,
  readMemeTask,
  submitMemeGeneration,
  submitMemeInput,
} from './generate.server.ts'
import { rejectWhenGenerationClosed } from './generation.middleware.ts'

export { MEME_TERMS_VERSION } from './terms.ts'

// Server Function 的序列化器只保留原生 Error 字段；在 RPC 边界只抛出可公开的业务错误。
function publicError(error: AppError): never {
  const response = toErrorResponse(error)
  setResponseStatus(response.status)
  throw response.body.error
}

async function runMemeAction<T>(action: () => Promise<T>) {
  try {
    return await action()
  } catch (error) {
    if (error instanceof AppError) publicError(error)
    throw error
  }
}

function validateInput<T extends z.ZodType>(schema: T, input: z.input<T>): z.output<T> {
  const result = schema.safeParse(input)
  if (!result.success)
    publicError(new AppError('INVALID_REQUEST', 'Check your request details and try again.'))
  return result.data
}

// 真实生成关闭时最先拒收：先于会话、媒体插件绑定与输入校验
export const submitMeme = createServerFn({ method: 'POST' })
  .middleware([rejectWhenGenerationClosed, withRealSession])
  .inputValidator((input: { memeId: string; fileId: string; rightsConfirmed?: boolean }) =>
    validateInput(submitMemeInput, input),
  )
  .handler(({ context, data }) =>
    runMemeAction(() => {
      const submit = plugins.find(({ id }) => id === 'media')?.entry.submitMemeMedia
      if (!submit || pluginUnavailable(getWebRuntime(), 'media'))
        throw new AppError(
          'MODEL_UNAVAILABLE',
          'Meme generation is unavailable right now. Please try again later.',
          { status: 503 },
        )
      return submitMemeGeneration(context.db, context.user.id, data, submit)
    }),
  )

export const getMemeTask = createServerFn({ method: 'GET' })
  .middleware([withRealSession])
  .inputValidator((input: { taskId: string }) =>
    validateInput(z.strictObject({ taskId: z.uuid() }), input),
  )
  .handler(({ context, data }) =>
    runMemeAction(() => readMemeTask(context.db, context.user.id, data.taskId)),
  )

export const acceptTerms = createServerFn({ method: 'POST' })
  .middleware([withRealSession])
  .inputValidator((input: z.input<typeof memeConsentInput>) =>
    validateInput(memeConsentInput, input),
  )
  .handler(({ context, data }) =>
    runMemeAction(() => readMemeConsent(context.db, context.user.id, data)),
  )
