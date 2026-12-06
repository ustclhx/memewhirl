// 构建时写死的值（vite.config.ts 的 define）：wrangler.jsonc 当前环境的 MEME_GENERATION。
// 页面（含预渲染的首页与梗落地页）和服务器共用这一个值；本模块会进入客户端包，只读 define，不引入其他依赖。
declare const __MEME_GENERATION__: string | undefined

function builtMemeGeneration(): string | undefined {
  return typeof __MEME_GENERATION__ === 'string' ? __MEME_GENERATION__ : undefined
}

/**
 * 真实视频生成是否开放。只有 `MEME_GENERATION=closed` 时关闭（忽略首尾空白与大小写），
 * 其余取值与未设置（预发、本地、未经构建的测试）一律开放。
 * 关闭时服务器在任何副作用之前拒收生成提交与图片上传（错误码 GENERATION_CLOSED，503），
 * 生成页上传区与生成按钮不可用，首页、梗落地页与生成页写明暂未开放。
 * 开放时把 wrangler.jsonc 的 production 变量改为 `open` 再发布。
 */
export function memeGenerationOpen(value: string | undefined = builtMemeGeneration()): boolean {
  return value?.trim().toLowerCase() !== 'closed'
}
