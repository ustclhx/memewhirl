// 构建时写死的部署环境（web 由 vite.config.ts 的 define、jobs 由 wrangler.jsonc 各环境的 define 注入），
// 取值为构建所用的 Wrangler 环境名（production / staging），本地开发为 development，未经构建的测试为 unbuilt。
// 运行时变量与监控环境标签都改不了它：「只能在非生产生效」的开关以它为准，生产构建下一律不生效。
declare const __DEPLOY_ENV__: string | undefined

export function buildDeployEnv(): string {
  return typeof __DEPLOY_ENV__ === 'string' ? __DEPLOY_ENV__ : 'unbuilt'
}

export function isProductionBuild(deployEnv: string = buildDeployEnv()): boolean {
  return deployEnv === 'production'
}
