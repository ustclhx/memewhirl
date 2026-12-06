import { memeGenerationOpen } from '@memewhirl/config/meme-generation'
import { toErrorResponse } from '@memewhirl/shared'
import { createMiddleware } from '@tanstack/react-start'
import { setResponseStatus } from '@tanstack/react-start/server'
import { generationClosed } from './generation.server.ts'

/**
 * Server Function 的第一个中间件：真实生成关闭时先于会话、绑定检查与输入校验返回 GENERATION_CLOSED（503）。
 * Server Function 的序列化器只保留原生 Error 字段，这里与 generate.functions.ts 一样抛出可公开的错误体。
 */
export const rejectWhenGenerationClosed = createMiddleware({ type: 'function' }).server(
  ({ next }) => {
    if (memeGenerationOpen()) return next()
    const { status, body } = toErrorResponse(generationClosed())
    setResponseStatus(status)
    throw body.error
  },
)
