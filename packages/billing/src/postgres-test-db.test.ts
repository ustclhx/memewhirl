import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// 集成测试的库由 vitest.config.ts 的 resolveTestDatabase 统一解析（worktree 库、<项目>_test、CI 的 <项目>_ci）。
// 测试文件自己读 .env.worktree 或写死库名规则，会拒绝仓库支持的隔离库（零用例执行），或绕过统一的隔离检查。
const packages = fileURLToPath(new URL('../../', import.meta.url))

function postgresTests(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : postgresTests(path)
    return entry.name.endsWith('.postgres.test.ts') ? [path] : []
  })
}

it('packages 下的 *.postgres.test.ts 不自己读 .env.worktree、不写死隔离库名规则', () => {
  const files = readdirSync(packages).flatMap((name) => {
    try {
      return postgresTests(join(packages, name, 'src'))
    } catch {
      return []
    }
  })
  expect(files.length).toBeGreaterThan(0)
  const offenders = files.filter((file) => {
    const source = readFileSync(file, 'utf8')
    return /readLocalEnv|worktree-env|_wt_\[|_wt_'|_ci'/.test(source)
  })
  // 改法：用本包 vitest.config.ts 放进环境的连接串；需要再核对库名时用 src/postgres-test-db.ts
  // 的 isolatedTestDatabaseUrl()（与 @memewhirl/db/test-database 的 isIsolatedDatabaseName 同一规则）
  expect(offenders.map((file) => file.slice(packages.length))).toEqual([])
})
