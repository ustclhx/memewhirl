import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkRelease, stagingRunsViaGh } from './check-release.mjs'
import { checkRollback, workersDeployed } from './check-rollback.mjs'
import { checkCi, checkSentry, ciRunsViaGh, workflowRunsViaGh } from './release-policy.mjs'

const sha = 'a'.repeat(40)
const current = 'b'.repeat(40)
const success = {
  head_sha: sha,
  head_branch: 'main',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
}
const quiet = { write: () => {}, summary: () => {} }

test('CI defaults to live and accepts only successful main push runs for the exact SHA', async () => {
  for (const runs of [
    [],
    [{ ...success, head_sha: current }],
    [{ ...success, head_branch: 'feature' }],
    [{ ...success, event: 'pull_request' }],
    [{ ...success, conclusion: 'failure' }],
    [{ ...success, status: 'in_progress', conclusion: null }],
    [{ ...success, status: 'queued', conclusion: 'success' }],
  ]) {
    assert.equal(await checkCi(sha, { ...quiet, ciRuns: async () => runs }), 1)
  }
  assert.equal(await checkCi(sha, { ...quiet, ciRuns: async () => [success] }), 0)
})

test('testing bypass logs its type, reason and actor without querying CI', async () => {
  const logs = []
  const summaries = []
  assert.equal(
    await checkCi(sha, {
      phase: 'testing',
      actor: 'maintainer',
      write: (line) => logs.push(line),
      summary: (value) => summaries.push(value),
      ciRuns: () => assert.fail('must bypass CI query'),
    }),
    0,
  )
  assert.match(logs[0], /::warning.*testing.*RELEASE_PHASE=testing.*maintainer/)
  assert.match(summaries[0], /testing.*RELEASE_PHASE=testing.*maintainer/s)
})

test('testing bypass preserves an explicitly supplied reason', async () => {
  const summaries = []
  assert.equal(
    await checkCi(sha, {
      ...quiet,
      phase: 'testing',
      reason: 'pre-launch validation',
      summary: (value) => summaries.push(value),
    }),
    0,
  )
  assert.match(summaries[0], /pre-launch validation/)
})

test('hotfix bypass requires dispatch and a nonempty reason, and records escaped audit data', async () => {
  for (const options of [
    { event: 'push', reason: 'urgent' },
    { event: 'workflow_dispatch', reason: '  ' },
  ]) {
    assert.equal(await checkCi(sha, { ...quiet, bypass: 'hotfix', ...options }), 1)
  }
  const logs = []
  const summaries = []
  assert.equal(
    await checkCi(sha, {
      event: 'workflow_dispatch',
      bypass: 'hotfix',
      reason: 'outage\n::error::<script>',
      actor: 'operator',
      write: (line) => logs.push(line),
      summary: (value) => summaries.push(value),
    }),
    0,
  )
  assert.match(logs[0], /hotfix.*outage%0A.*operator/)
  assert.ok(!summaries[0].includes('<script>'))
})

test('unknown release phase fails closed', async () => {
  assert.equal(await checkCi(sha, { ...quiet, phase: 'test', ciRuns: async () => [success] }), 1)
})

test('Sentry configuration is required in live, including when the phase is unset', () => {
  assert.equal(checkSentry({}, quiet), 1)
  assert.equal(checkSentry({ RELEASE_PHASE: 'testing' }, quiet), 0)
  const config = {
    SENTRY_DSN: 'dsn',
    SENTRY_AUTH_TOKEN: 'token',
    SENTRY_ORG: 'org',
    SENTRY_PROJECT: 'project',
  }
  assert.equal(checkSentry(config, quiet), 0)
  assert.equal(checkSentry({ ...config, SENTRY_DSN: '' }, quiet), 1)
})

function rollback(options = {}) {
  return checkRollback(sha, {
    ...quiet,
    productionDeployed: async () => true,
    currentVersion: async () => current,
    isAncestor: async (a, b) => a === sha && b === current,
    addedMigrations: async () => ['packages/db/migrations/0016_change.sql'],
    migrationSql: async () =>
      '-- rollback-safe: adds a nullable column\nALTER TABLE x ADD COLUMN y text;',
    ...options,
  })
}

test('rollback allows only migrations with nonempty rollback-safe reasons', async () => {
  assert.equal(await rollback(), 0)
  for (const sql of [
    'ALTER TABLE x DROP COLUMN y;',
    '-- rollback-safe:   \nSELECT 1;',
    "SELECT '-- rollback-safe: not a comment';",
  ]) {
    assert.equal(await rollback({ migrationSql: async () => sql }), 1)
  }
})

test('rollback reads migration content from the running production SHA', async () => {
  await rollback({
    addedMigrations: async (target, running) => {
      assert.equal(target, sha)
      assert.equal(running, current)
      return ['packages/db/migrations/0016_change.sql']
    },
    migrationSql: async (running, file) => {
      assert.equal(running, current)
      assert.equal(file, 'packages/db/migrations/0016_change.sql')
      return '-- rollback-safe: expand only'
    },
  })
})

test('forward release and same version need no rollback migration declarations', async () => {
  assert.equal(await rollback({ currentVersion: async () => sha }), 0)
  assert.equal(
    await rollback({
      isAncestor: async (a, b) => a === current && b === sha,
      addedMigrations: () => assert.fail('forward release'),
    }),
    0,
  )
  assert.equal(await rollback({ addedMigrations: async () => [] }), 0)
})

test('rollback refuses unknown production versions and divergent history', async () => {
  assert.equal(await rollback({ currentVersion: async () => 'unknown' }), 1)
  assert.equal(await rollback({ isAncestor: async () => false }), 1)
  assert.equal(
    await rollback({
      currentVersion: async () => {
        throw new Error('unavailable')
      },
    }),
    1,
  )
})

test('rollback CLI uses real git history from an old checkout without release scripts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-rollback-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  git('init')
  git('config', 'user.name', 'Release test')
  git('config', 'user.email', 'release@example.test')
  mkdirSync(join(dir, 'packages/db/migrations'), { recursive: true })
  writeFileSync(join(dir, 'packages/db/migrations/0000_base.sql'), 'SELECT 1;')
  git('add', '.')
  git('commit', '-m', 'base')
  const target = git('rev-parse', 'HEAD')
  writeFileSync(
    join(dir, 'packages/db/migrations/0001_safe.sql'),
    '-- rollback-safe: expand only\nSELECT 1;',
  )
  git('add', '.')
  git('commit', '-m', 'safe migration')
  const safe = git('rev-parse', 'HEAD')
  writeFileSync(join(dir, 'packages/db/migrations/0002_unsafe.sql'), 'DROP TABLE business;')
  git('add', '.')
  git('commit', '-m', 'unsafe migration')
  const unsafe = git('rev-parse', 'HEAD')
  git('checkout', target)
  const preload = join(dir, 'health.mjs')
  writeFileSync(
    preload,
    // Cloudflare 的 Worker 查询返回「存在」，健康接口返回运行中的版本
    "globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).startsWith('https://api.cloudflare.com/') ? { success: true, errors: [], result: {} } : { version: process.env.RUNNING_SHA }))",
  )
  const cli = fileURLToPath(new URL('./check-rollback.mjs', import.meta.url))
  const invoke = (current) =>
    spawnSync(process.execPath, ['--import', preload, cli, target], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        RUNNING_SHA: current,
        PRODUCTION_URL: 'https://production.example',
        // 预加载的 fetch 对 Worker 查询也返回 200：按已有生产处理，继续走健康版本与迁移检查
        PRODUCTION_WORKERS: 'web-production,jobs-production',
        CLOUDFLARE_ACCOUNT_ID: 'account',
        CLOUDFLARE_API_TOKEN: 'token',
      },
    })
  const allowed = invoke(safe)
  assert.equal(allowed.status, 0, allowed.stderr)
  assert.match(allowed.stderr, /0001_safe.sql/)
  const rejected = invoke(unsafe)
  assert.equal(rejected.status, 1, rejected.stderr)
  assert.match(rejected.stderr, /0002_unsafe.sql lacks -- rollback-safe/)
})

test('first release passes only when no production Worker exists', async () => {
  let healthRead = false
  const firstRelease = await rollback({
    productionDeployed: async () => false,
    currentVersion: async () => {
      healthRead = true
      return current
    },
  })
  assert.equal(firstRelease, 0)
  assert.equal(healthRead, false)
})

test('existing production with unavailable health is rejected', async () => {
  assert.equal(
    await rollback({
      currentVersion: async () => {
        throw new Error('health unavailable')
      },
    }),
    1,
  )
  // 查不到部署状态时不能当作首发
  assert.equal(
    await rollback({
      productionDeployed: async () => {
        throw new Error('lookup failed')
      },
    }),
    1,
  )
})

test('existing production rejects rollback over incompatible migrations', async () => {
  assert.equal(await rollback({ migrationSql: async () => 'ALTER TABLE x DROP COLUMN y;' }), 1)
})

test('worker lookup treats only Cloudflare not-found 10007 as absent, everything else as an error', async () => {
  const json = (status, body) => new Response(JSON.stringify(body), { status })
  const notFound = () =>
    json(404, {
      success: false,
      errors: [{ code: 10007, message: 'workers.api.error.script_not_found' }],
    })
  const found = () =>
    json(200, { success: true, errors: [], messages: [], result: { compatibility_date: 'x' } })
  const reply = (responses) => {
    const queue = [...responses]
    return async () => queue.shift()()
  }
  const input = { accountId: 'acc', token: 'tok' }
  const names = ['web-production', 'jobs-production']
  assert.equal(
    await workersDeployed(names, { ...input, fetchImpl: reply([notFound, notFound]) }),
    false,
  )
  assert.equal(
    await workersDeployed(names, { ...input, fetchImpl: reply([found, notFound]) }),
    true,
  )
  for (const bad of [
    () => new Response('<html>Not Found</html>', { status: 404 }),
    () => json(404, { success: false, errors: [{ code: 7003, message: 'Could not route' }] }),
    () => json(200, { success: false, errors: [{ code: 10000 }] }),
    () => json(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] }),
    // 「不存在」和权限错误混在一起：不能当首发
    () =>
      json(404, {
        success: false,
        errors: [{ code: 10007 }, { code: 10000, message: 'Authentication error' }],
      }),
    () => json(404, { success: false, errors: [] }),
  ]) {
    await assert.rejects(workersDeployed(names, { ...input, fetchImpl: reply([notFound, bad]) }))
  }
  // 成功标志与错误列表、设置对象互相矛盾的答复不算「存在」，也不算「不存在」：一律停止
  for (const contradictory of [
    () => json(200, { success: true, errors: [{ code: 10000, message: 'Authentication error' }] }),
    () => json(200, { success: true, errors: [] }),
    () => json(200, { success: true, errors: [], result: null }),
    () => json(200, { success: true, errors: [], result: [] }),
    () => json(200, { success: true, result: {} }),
    () => json(500, { success: true, errors: [], result: {} }),
  ]) {
    await assert.rejects(
      workersDeployed(names, { ...input, fetchImpl: reply([notFound, contradictory]) }),
    )
  }
  // 端到端：一个明确不存在、一个矛盾答复时，判定失败、不标首发、不读健康接口
  {
    let marked = false
    let healthRead = false
    const code = await rollback({
      productionDeployed: () =>
        workersDeployed(names, {
          ...input,
          fetchImpl: reply([
            notFound,
            () => json(200, { success: true, errors: [{ code: 10000 }] }),
          ]),
        }),
      markFirstRelease: async () => {
        marked = true
      },
      currentVersion: async () => {
        healthRead = true
        return current
      },
    })
    assert.equal(code, 1)
    assert.equal(marked, false)
    assert.equal(healthRead, false)
  }
  // 名单必须正好两个不同的 Worker
  await assert.rejects(
    workersDeployed(['web-production'], { ...input, fetchImpl: reply([notFound]) }),
  )
  await assert.rejects(
    workersDeployed(['web-production', 'web-production'], {
      ...input,
      fetchImpl: reply([notFound, notFound]),
    }),
  )
  await assert.rejects(
    workersDeployed(names, { accountId: '', token: 'tok', fetchImpl: reply([]) }),
  )
})

test('first release marks the workflow so secrets are injected with the first deploy', async () => {
  let marked = false
  assert.equal(
    await rollback({
      productionDeployed: async () => false,
      markFirstRelease: async () => {
        marked = true
      },
    }),
    0,
  )
  assert.equal(marked, true)
  marked = false
  await rollback({ markFirstRelease: async () => (marked = true) })
  assert.equal(marked, false)
})

// ---------- 读取运行记录：按 head_sha、逐页读完、不用 status=success 筛选 ----------

/** gh 命令替身：记录实际参数，按页输出（--paginate 配 --jq 时每条一行、跨页连续） */
function ghStub(pages) {
  const calls = []
  const exec = async (command, args) => {
    calls.push([command, ...args])
    return {
      stdout: pages.map((page) => page.map((run) => `${JSON.stringify(run)}\n`).join('')).join(''),
    }
  }
  return { calls, exec }
}

test('读运行记录：按 head_sha 查询、--paginate 逐页读完，请求里没有 status=success 筛选', async () => {
  process.env.GITHUB_REPOSITORY = 'owner/repo'
  const page1 = Array.from({ length: 100 }, () => ({ ...success, conclusion: 'failure' }))
  const page2 = [success]
  const ci = ghStub([page1, page2])
  const runs = await ciRunsViaGh(sha, ci.exec)
  assert.equal(runs.length, 101)
  const [command, ...args] = ci.calls[0] ?? []
  assert.equal(command, 'gh')
  assert.ok(args.includes('--paginate'))
  const url = args.find((arg) => arg.startsWith('repos/'))
  assert.match(url ?? '', /^repos\/owner\/repo\/actions\/workflows\/ci\.yml\/runs\?/)
  const query = new URLSearchParams((url ?? '').split('?')[1])
  assert.equal(query.get('head_sha'), sha)
  assert.equal(query.get('branch'), 'main')
  assert.equal(query.get('event'), 'push')
  assert.equal(query.get('status'), null)
  // 第 101 条（第 2 页）的成功记录要算上
  assert.equal(await checkCi(sha, { ...quiet, ciRuns: () => ciRunsViaGh(sha, ci.exec) }), 0)

  const staging = ghStub([[{ head_sha: sha, status: 'completed', conclusion: 'success' }]])
  await stagingRunsViaGh(sha, staging.exec)
  const stagingUrl = staging.calls[0]?.find((arg) => arg.startsWith('repos/'))
  assert.match(stagingUrl ?? '', /workflows\/deploy-staging\.yml\/runs\?/)
  assert.equal(new URLSearchParams((stagingUrl ?? '').split('?')[1]).get('status'), null)
  assert.ok(staging.calls[0]?.includes('--paginate'))
})

test('同一提交多次运行：有一次已完成且成功即通过；只有进行中或失败、或成功的是别的提交都不通过', async () => {
  process.env.GITHUB_REPOSITORY = 'owner/repo'
  const decide = (pages) => {
    const stub = ghStub(pages)
    return checkCi(sha, { ...quiet, ciRuns: () => ciRunsViaGh(sha, stub.exec) })
  }
  assert.equal(
    await decide([
      [
        { ...success, conclusion: 'failure' },
        { ...success, conclusion: 'cancelled' },
      ],
      [success],
    ]),
    0,
  )
  assert.equal(await decide([[{ ...success, status: 'in_progress', conclusion: null }]]), 1)
  assert.equal(
    await decide([[{ ...success, conclusion: 'failure' }], [{ ...success, head_sha: current }]]),
    1,
  )
  assert.equal(await decide([]), 1)
})

test('预发查询：按 head_sha 查询；第 2 页（第 101 条起）的成功记录要算上；只看 conclusion 不够，要求已完成', async () => {
  process.env.GITHUB_REPOSITORY = 'owner/repo'
  const done = { head_sha: sha, status: 'completed', conclusion: 'success' }
  const release = (pages) => {
    const stub = ghStub(pages)
    return {
      stub,
      result: checkRelease(sha, {
        ...quiet,
        isOnMain: async () => true,
        stagingRuns: () => stagingRunsViaGh(sha, stub.exec),
        ciRuns: async () => [success],
      }),
    }
  }
  // 查询带 head_sha
  const first = release([[done]])
  assert.equal(await first.result, 0)
  const url = first.stub.calls[0]?.find((arg) => arg.startsWith('repos/'))
  assert.equal(new URLSearchParams((url ?? '').split('?')[1]).get('head_sha'), sha)
  // 第 1 页 100 条失败，第 2 页才有成功：读到第 101 条并通过
  const failed = { ...done, conclusion: 'failure' }
  assert.equal(await release([Array.from({ length: 100 }, () => failed), [done]]).result, 0)
  // 进行中、排队中（即使 conclusion 写着 success）都不算
  assert.equal(await release([[{ ...done, status: 'in_progress', conclusion: null }]]).result, 1)
  assert.equal(await release([[{ ...done, status: 'queued' }]]).result, 1)
})
