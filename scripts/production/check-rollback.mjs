import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { isMain } from '../lib/is-main.mjs'

const execFileAsync = promisify(execFile)
const fullSha = /^[0-9a-f]{40}$/

export async function checkRollback(
  target,
  {
    productionDeployed,
    markFirstRelease,
    currentVersion,
    isAncestor,
    addedMigrations,
    migrationSql,
    write = console.error,
  },
) {
  try {
    // 生产只能手动发布，首发也走这里：只有 Cloudflare 明确答复 web、jobs 两个生产 Worker 都还不存在时才放行；
    // 查询失败或任一 Worker 已存在，都按已有生产处理，继续要求健康版本与回滚兼容检查。
    if ((await productionDeployed()) === false) {
      write('rollback check: first production release, no production Worker exists yet')
      await markFirstRelease?.()
      return 0
    }
    const current = await currentVersion()
    if (!fullSha.test(target ?? '') || !fullSha.test(current ?? '')) {
      write('rollback check: target and production health version must be full commit SHAs')
      return 1
    }
    if (target === current || (await isAncestor(current, target))) {
      write('rollback check: same version or forward release')
      return 0
    }
    if (!(await isAncestor(target, current))) {
      write('rollback check: versions have divergent history; use a forward fix')
      return 1
    }
    const files = await addedMigrations(target, current)
    for (const file of files) {
      // 声明必须来自已运行版本，不能用目标 tag 或后补注释冒充已部署的兼容约定。
      const sql = await migrationSql(current, file)
      if (!/^\s*-- rollback-safe:[ \t]*\S[^\r\n]*$/m.test(sql)) {
        write(`rollback check: ${file} lacks -- rollback-safe: <reason>; use a forward fix`)
        return 1
      }
      write(`rollback check: compatible migration ${file}`)
    }
    write(`rollback check: ${files.length} newer migrations are compatible`)
    return 0
  } catch {
    // git / health 的原始错误可能含地址或凭据，只输出脱敏结论。
    write(
      'rollback check: cannot verify production version or migration history; use a forward fix',
    )
    return 1
  }
}

async function git(args) {
  return (await execFileAsync('git', args)).stdout.trim()
}

/**
 * 两个生产 Worker 是否已存在（Cloudflare「Worker 设置」接口，按 Worker 名逐个查）：
 * - HTTP 成功、`success: true`、`errors` 为空数组且 `result` 是设置对象 → 存在；
 * - HTTP 404 且错误全部是 10007（Worker 不存在，与 Wrangler 的判断一致）→ 不存在；
 * - 其他任何响应（普通 404、权限错误、`success: false`、成功却带错误或缺设置对象等矛盾答复、无法解析）
 *   都抛错，由调用方拒绝发布。
 * 名单必须正好是两个不同的 Worker 名，缺任一项输入也抛错。
 * https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/script_and_version_settings/
 */
export const WORKER_NOT_FOUND_CODE = 10007

export async function workersDeployed(names, { accountId, token, fetchImpl = fetch }) {
  if (!accountId || !token) throw new Error('missing Cloudflare lookup input')
  if (names.length !== 2 || new Set(names).size !== 2 || names.some((name) => !name))
    throw new Error('expected exactly two distinct production Worker names')
  const results = await Promise.all(
    names.map(async (name) => {
      const response = await fetchImpl(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${encodeURIComponent(name)}/settings`,
        { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) },
      )
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error(`worker lookup returned non-JSON: ${response.status}`)
      }
      // 只有完整的正常答复才算存在：成功标志与错误列表、设置对象互相矛盾时不能据此进入常规发布
      if (
        response.ok &&
        body?.success === true &&
        Array.isArray(body.errors) &&
        body.errors.length === 0 &&
        body.result &&
        typeof body.result === 'object' &&
        !Array.isArray(body.result)
      )
        return true
      // 只认明确且唯一的「Worker 不存在」：错误列表非空且每一条都是 10007；混入其他错误（如权限）一律拒绝
      const codes = Array.isArray(body?.errors) ? body.errors.map((error) => error?.code) : []
      if (
        response.status === 404 &&
        body?.success === false &&
        codes.length > 0 &&
        codes.every((code) => code === WORKER_NOT_FOUND_CODE)
      )
        return false
      throw new Error(`worker lookup failed: ${response.status}`)
    }),
  )
  return results.some(Boolean)
}

if (isMain(import.meta.url)) {
  process.exitCode = await checkRollback(process.argv[2], {
    productionDeployed: () =>
      workersDeployed((process.env.PRODUCTION_WORKERS ?? '').split(',').filter(Boolean), {
        accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
        token: process.env.CLOUDFLARE_API_TOKEN,
      }),
    // 工作流据此在首发时随部署注入密钥（见 deploy-production.yml），已有生产不注入
    markFirstRelease: async () => {
      if (process.env.GITHUB_OUTPUT)
        (await import('node:fs')).appendFileSync(process.env.GITHUB_OUTPUT, 'first_release=true\n')
    },
    currentVersion: async () => {
      const url = new URL('/api/health', process.env.PRODUCTION_URL)
      if (url.protocol !== 'https:') throw new Error('HTTPS is required')
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' })
      if (!response.ok) throw new Error('health unavailable')
      return (await response.json()).version
    },
    isAncestor: async (a, b) => {
      try {
        await git(['merge-base', '--is-ancestor', a, b])
        return true
      } catch (error) {
        if (error.code === 1) return false
        throw error
      }
    },
    addedMigrations: async (target, current) => {
      const files = await git([
        'diff',
        '--name-only',
        '--diff-filter=A',
        target,
        current,
        '--',
        'packages/db/migrations/*.sql',
      ])
      return files ? files.split('\n') : []
    },
    migrationSql: (current, file) => git(['show', `${current}:${file}`]),
  })
}
