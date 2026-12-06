import { memeGenerationOpen } from '@memewhirl/config/meme-generation'
import { AppError } from '@memewhirl/shared'

export const generationClosed = () =>
  new AppError('GENERATION_CLOSED', "Video generation isn't live yet. No credits were used.", {
    status: 503,
  })

/**
 * 真实生成关闭时拒收（@memewhirl/config 的 meme-generation）。HTTP 上传接口与生成业务函数在第一步调用：
 * 先于读会话以外的一切数据库读写、预扣积分、免费次数、建任务、模型调用与图片审核，关闭时不产生费用。
 * Server Function 用 generation.middleware.ts 的中间件，放在中间件链最前面。
 */
export function assertMemeGenerationOpen() {
  if (!memeGenerationOpen()) throw generationClosed()
}
