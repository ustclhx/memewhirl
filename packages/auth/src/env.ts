import { buildDeployEnv, isProductionBuild, loadEnv, type TemplateConfig } from '@memewhirl/config'
import { z } from 'zod'

/** `createAuth` 读取的环境变量（docs/07-infrastructure.md §4）。 */
export interface AuthEnv {
  readonly BETTER_AUTH_SECRET?: string | undefined
  readonly APP_URL?: string | undefined
  /** 已验证邮箱的首次管理员名单；逗号分隔，空值禁用 */
  readonly BOOTSTRAP_ADMIN_EMAILS?: string | undefined
  /**
   * 后台重新验证的救援开关（docs/runbooks/admin-step-up-rescue.md）：`1` 时引导名单内的管理员
   * 可改用邮箱验证码完成重新验证。只在应急时设置，问题解决后删除。
   */
  readonly ADMIN_STEP_UP_RESCUE?: string | undefined
  readonly GOOGLE_CLIENT_ID?: string | undefined
  readonly GOOGLE_CLIENT_SECRET?: string | undefined
  readonly GITHUB_CLIENT_ID?: string | undefined
  readonly GITHUB_CLIENT_SECRET?: string | undefined
  /** `auth.turnstile=true` 时必填 */
  readonly TURNSTILE_SECRET_KEY?: string | undefined
  /**
   * 还没建好凭据的 OAuth 提供方（逗号分隔，如 `google`）：这些提供方的凭据改为可选，缺凭据时登录页不显示入口。
   * 生产构建下不生效（见 @memewhirl/config 的 isProductionBuild）；生产配置检查也禁止设置。
   */
  readonly AUTH_OAUTH_PENDING?: string | undefined
}

/** 凭据可缺的 OAuth 提供方；生产构建下一律为空（只认构建时写死的部署环境，运行时配置改不了） */
export function pendingOAuthProviders(
  env: AuthEnv,
  deployEnv: string = buildDeployEnv(),
): ReadonlySet<string> {
  if (isProductionBuild(deployEnv)) return new Set()
  return new Set(
    (env.AUTH_OAUTH_PENDING ?? '')
      .split(',')
      .map((provider) => provider.trim())
      .filter(Boolean),
  )
}

const secret = z.string().min(1)

/**
 * 按模板配置校验认证所需的变量：只有启用的 OAuth 提供方要求对应的 client id / secret，
 * 启用 Turnstile 时要求 `TURNSTILE_SECRET_KEY`。平台能力由调用方通过 CreateAuthDeps 注入，不进入标量 env。
 * 失败时抛出 `EnvValidationError`（只含变量名，不含取值）。
 */
export function parseAuthEnv(
  env: AuthEnv,
  config: TemplateConfig,
  deployEnv: string = buildDeployEnv(),
) {
  const pending = pendingOAuthProviders(env, deployEnv)
  const oauth = new Set(config.auth.oauth.filter((provider) => !pending.has(provider)))
  const optional = secret.optional()
  const schema = z.object({
    // Better Auth 要求至少 32 个字符
    BETTER_AUTH_SECRET: z.string().min(32),
    APP_URL: z.url(),
    BOOTSTRAP_ADMIN_EMAILS: z.string().optional(),
    ADMIN_STEP_UP_RESCUE: z.string().optional(),
    GOOGLE_CLIENT_ID: oauth.has('google') ? secret : optional,
    GOOGLE_CLIENT_SECRET: oauth.has('google') ? secret : optional,
    GITHUB_CLIENT_ID: oauth.has('github') ? secret : optional,
    GITHUB_CLIENT_SECRET: oauth.has('github') ? secret : optional,
    TURNSTILE_SECRET_KEY: config.auth.turnstile ? secret : optional,
    // 原样带出，createAuth 对同一份配置二次解析时仍认得
    AUTH_OAUTH_PENDING: z.string().optional(),
  })
  return loadEnv(env, schema)
}
