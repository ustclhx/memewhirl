import { AppError } from '@memewhirl/shared'
import { memeGenerationOpen } from './generation.ts'

/**
 * 真实生成关闭时拒收（generation.ts）。生成提交与图片上传的每个入口都在第一步调用：
 * 先于读会话以外的一切数据库读写、预扣积分、免费次数、建任务、模型调用与图片审核，关闭时不产生费用。
 */
export function assertMemeGenerationOpen() {
  if (!memeGenerationOpen())
    throw new AppError(
      'GENERATION_CLOSED',
      "Video generation isn't live yet. No credits were used.",
      { status: 503 },
    )
}
