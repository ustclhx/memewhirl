#!/usr/bin/env -S node --experimental-strip-types
import { createDb } from '@memewhirl/db'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { syncCatalog } from '../src/catalog.ts'
import { createPayPalProvider } from '../src/paypal/index.ts'
import { createStripeProvider } from '../src/stripe/adapter.ts'
import { failureLines, LiveSyncError, loadOptionalEnvFile } from './sync-failure.ts'

// This CLI has no production/live path. Credentials are supplied only at the later gate.
// 配置读取、客户端初始化、同步和关闭都走同一个安全出口：不打印原始异常和 cause（连接串、口令、支付平台的说明文字）
async function run() {
  // 本地 .env.local 在脚本里读（不用 node --env-file-if-exists）：文件有问题时也走下面的安全出口
  loadOptionalEnvFile(new URL('../../../.env.local', import.meta.url))
  if (readLocalEnv('BILLING_SYNC_MODE') !== 'test')
    throw new LiveSyncError('BILLING_SYNC_MODE=test is required; live/production sync is forbidden')
  // 只同步 template.config.ts 启用的渠道：暂停的渠道（如 MemeWhirl 的 PayPal）不要求凭据、也不动它的价格映射
  const { default: templateConfig } = await import('../../../template.config.ts')
  const enabled: readonly string[] = templateConfig.billing.providers
  const secretKey = readLocalEnv('STRIPE_SECRET_KEY')
  const clientId = readLocalEnv('PAYPAL_CLIENT_ID')
  const clientSecret = readLocalEnv('PAYPAL_CLIENT_SECRET')
  if (enabled.includes('stripe') && !secretKey?.startsWith('sk_test_'))
    throw new LiveSyncError('An explicit Stripe test secret key (sk_test_) is required')
  if (enabled.includes('paypal') && (!clientId || !clientSecret))
    throw new LiveSyncError('Explicit PayPal sandbox credentials are required')
  const url = readLocalEnv('CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE')
  if (!url) throw new LiveSyncError('Missing local billing database URL')
  const tokens = new Map<string, { value: string; expiresAt: number }>()
  const providers = []
  if (enabled.includes('stripe') && secretKey)
    // 卡账单站名后缀取根配置：之后新建的订阅商品带「账户缩短前缀 后缀」描述（已有商品不改）
    providers.push(
      createStripeProvider({
        secretKey,
        webhookSecret: '',
        statementSuffix: templateConfig.billing.statementSuffix,
      }),
    )
  if (enabled.includes('paypal') && clientId && clientSecret)
    providers.push(
      createPayPalProvider({
        environment: 'sandbox',
        clientId,
        clientSecret,
        fetch,
        cache: {
          async get(key) {
            const token = tokens.get(key)
            return token && token.expiresAt > Date.now() ? token.value : null
          },
          async put(key, value, options) {
            tokens.set(key, { value, expiresAt: Date.now() + options.expirationTtl * 1000 })
          },
        },
      }),
    )
  const db = createDb({ connectionString: url })
  try {
    console.log(
      `Synced ${await syncCatalog(db, providers)} credit pack price mappings in test/sandbox mode.`,
    )
  } finally {
    await db.$client.end()
  }
}

try {
  await run()
} catch (error) {
  for (const line of failureLines(error, 'Billing sync failed')) console.error(line)
  process.exitCode = 1
}
