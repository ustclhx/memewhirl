import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createDb, plan, planPrice } from '@memewhirl/db'
import { databaseName, isIsolatedDatabaseName } from '@memewhirl/db/test-database'
import { DEFAULT_FREE_FEATURES } from '@memewhirl/entitlements'
import { newId } from '@memewhirl/shared'
import { eq } from 'drizzle-orm'
import { afterAll, expect, it } from 'vitest'

// 正式价格同步脚本的真实入口：演练会逐行打印库里每条 Stripe 价格的 provider_price_id。
// 这是脚本里唯一原样打印外部数据的输出路径——误把连接串填进价格编号时，它会经这里到达控制台，
// 只有入口安装的输出遮挡能挡住。用大写协议名和 1 个字符的虚构口令，守住大小写与短口令两种写法。
// 连接串由 vitest.config.ts 经 resolveTestDatabase 解析并做过隔离检查；这里再按同一规则核对库名，
// 且不接受 ALLOW_TEST_ON_DEV_DATABASE 放行的开发库（用例会写入并删除价格记录）
const url = process.env.BILLING_TEST_DATABASE_URL
if (!url) throw new Error('CLI redaction test requires the isolated test database URL')
const name = databaseName(url)
if (!isIsolatedDatabaseName(name))
  throw new Error(`CLI redaction test refuses non-isolated database ${name}`)
const db = createDb({ connectionString: url })
afterAll(() => db.$client.end())

const SCRIPT = fileURLToPath(new URL('../scripts/sync-stripe-live.ts', import.meta.url))
const FAKE_HOST = 'secret-db.internal.example'

it('库里误填成连接串的价格编号（含单引号口令）：演练只打印固定标记，标准输出与错误输出都不含口令和主机', async () => {
  const planId = newId()
  const key = `redact-probe-${planId.slice(-12)}`
  await db.insert(plan).values({
    id: planId,
    key,
    name: 'Redaction probe',
    type: 'credit_pack',
    credits: 1,
    features: DEFAULT_FREE_FEATURES,
    active: false,
  })
  try {
    for (const mapping of [
      `POSTGRES://leak:x@${FAKE_HOST}:5432/prod`,
      `PostgreSQL://leak:Fict1onalPass@${FAKE_HOST}/prod`,
      `postgres://leak:ab'cdQuotePass@${FAKE_HOST}/prod`,
    ])
      await db.insert(planPrice).values({
        planId,
        provider: 'stripe',
        providerPriceId: mapping,
        interval: null,
        amount: mapping.startsWith('POSTGRES') ? 101 : mapping.includes("'") ? 103 : 102,
        currency: 'USD',
        active: false,
      })
    const result = spawnSync(process.execPath, ['--experimental-strip-types', SCRIPT], {
      env: {
        PATH: process.env.PATH,
        CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: url,
        BILLING_SYNC_DATABASE_CONFIRM: name,
      },
      encoding: 'utf8',
      timeout: 60_000,
    })
    const out = `${result.stdout}\n${result.stderr}`
    // 两条探针行确实经真实入口打印到了标准输出
    for (const amount of [101, 102, 103])
      expect(result.stdout).toContain(`${key} USD ${amount} [unrecognized price id]`)
    for (const leaked of [FAKE_HOST, 'leak:', ':x@', 'Fict1onalPass', 'QuotePass', "ab'cd"])
      expect(out).not.toContain(leaked)
  } finally {
    await db.delete(planPrice).where(eq(planPrice.planId, planId))
    await db.delete(plan).where(eq(plan.id, planId))
  }
}, 90_000)
