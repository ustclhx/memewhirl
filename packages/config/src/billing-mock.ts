import { buildDeployEnv, isProductionBuild } from './deploy-env.ts'

/** 模拟支付只在明确允许的构建中开启，运行时配置不能更换部署目标。 */
export function isBillingMockEnabled(
  env: {
    PAYMENT_MODE?: string | undefined
    BILLING_MOCK?: string | undefined
  },
  deployEnv = buildDeployEnv(),
): boolean {
  return (
    !isProductionBuild(deployEnv) &&
    (deployEnv === 'development' || deployEnv === 'staging' || deployEnv === 'smoke') &&
    env.BILLING_MOCK === 'enabled' &&
    env.PAYMENT_MODE === 'test'
  )
}
