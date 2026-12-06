import { buildDeployEnv, isProductionBuild } from './deploy-env.ts'

// 构建时写死的真实生成开关：web 由 vite.config.ts 的 define 从 wrangler.jsonc 所选环境的
// vars.MEME_GENERATION 读出，jobs 由 wrangler.jsonc 各环境的 define 注入；两边取值由发布检查核对一致。
// 本模块会进入网页客户端包，只依赖 deploy-env，不引入其他配置。
declare const __MEME_GENERATION__: string | undefined

export const MEME_GENERATION_VALUES = ['open', 'closed'] as const

export function buildMemeGeneration(): string | undefined {
  return typeof __MEME_GENERATION__ === 'string' ? __MEME_GENERATION__ : undefined
}

/**
 * 真实视频生成是否开放。只有值恰为 `open` 时开放；生产构建漏设、拼错或其他任何值一律关闭。
 * 非生产构建（预发、本地开发、未经构建的测试）未设置时视为开放，设了则同样只认 `open`。
 * 关闭时 web 在任何副作用之前拒收生成提交与图片上传（GENERATION_CLOSED，503），
 * jobs 不排出梗队列、不执行媒体任务。这个开关只用于「首发前不开放」，关闭一个已开放的站另有步骤。
 */
export function memeGenerationOpen(
  value: string | undefined = buildMemeGeneration(),
  deployEnv: string = buildDeployEnv(),
): boolean {
  if (value === undefined || value === '') return !isProductionBuild(deployEnv)
  return value === 'open'
}
