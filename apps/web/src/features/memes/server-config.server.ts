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
}
