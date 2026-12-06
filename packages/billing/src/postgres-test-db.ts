import { databaseName, isIsolatedDatabaseName } from '@memewhirl/db/test-database'

/**
 * 本包集成测试的连接串：vitest.config.ts 经 resolveTestDatabase 解析并做过隔离检查后放进
 * BILLING_TEST_DATABASE_URL。这里按同一规则再核对一次库名（worktree 库、<项目>_test、CI 的 <项目>_ci），
 * 不接受 ALLOW_TEST_ON_DEV_DATABASE 放行的开发库：这些用例会写入并删除价格记录。
 * 测试文件不要自己读 .env.worktree 或写死库名规则（src/postgres-test-db.test.ts 检查）。
 */
export function isolatedTestDatabaseUrl(label: string): string {
  const url = process.env.BILLING_TEST_DATABASE_URL
  if (!url) throw new Error(`${label} requires the isolated test database URL`)
  const name = databaseName(url)
  if (!isIsolatedDatabaseName(name))
    throw new Error(`${label} refuses non-isolated database ${name}`)
  return url
}
