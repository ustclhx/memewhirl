import type { MemeId, MemeServer } from './types.ts'

// 模型与固定参数只在服务端使用。提示词由 web 在提交时从密钥读取。
export const memeServerConfig: Readonly<Record<MemeId, MemeServer>> = {
  dance: {
    modelKey: 'meme-dance',
    fixedParams: {},
  },
  hug: {
    modelKey: 'meme-hug',
    fixedParams: {},
  },
  // 与跳舞同一个图生视频模型和定价，只换提示词
  sway: {
    modelKey: 'meme-dance',
    fixedParams: {},
  },
  // 与跳舞同一个图生视频模型和定价，只换提示词
  headbop: {
    modelKey: 'meme-dance',
    fixedParams: {},
  },
  // 参考图生视频，时长与定价都和跳舞不同，单独登记模型
  'fashion-show': {
    modelKey: 'meme-fashion-show',
    fixedParams: {},
  },
}
