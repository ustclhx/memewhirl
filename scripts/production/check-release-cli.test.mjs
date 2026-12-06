import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// 命令级回归：用假的 gh 按 per_page 分页返回运行记录，不带 --paginate 时只给第一页，
// 并记录每次请求的参数；在临时 git 仓库里以 origin/main 上的提交运行 check-release.mjs。
const dir = mkdtempSync(join(tmpdir(), 'check-release-cli-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
git('init', '-q')
git(
  '-c',
  'user.name=t',
  '-c',
  'user.email=t@example.test',
  'commit',
  '-q',
  '--allow-empty',
  '-m',
  'base',
)
const sha = git('rev-parse', 'HEAD')
git('update-ref', 'refs/remotes/origin/main', sha)
const other = 'f'.repeat(40)

const bin = join(dir, 'bin')
execFileSync('mkdir', ['-p', bin])
writeFileSync(
  join(bin, 'gh'),
  `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const args = process.argv.slice(2)
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + '\\n')
const path = args.find((a) => a.startsWith('repos/'))
const runs = JSON.parse(path.includes('deploy-staging.yml') ? process.env.FAKE_STAGING : process.env.FAKE_CI)
const perPage = Number(new URL('https://x/' + path).searchParams.get('per_page') || 30)
const shown = args.includes('--paginate') ? runs : runs.slice(0, perPage)
for (const run of shown) process.stdout.write(JSON.stringify(run) + '\\n')
`,
)
chmodSync(join(bin, 'gh'), 0o755)
const cli = fileURLToPath(new URL('./check-release.mjs', import.meta.url))

const staging = (overrides) => ({
  head_sha: sha,
  head_branch: 'main',
  event: 'workflow_run',
  status: 'completed',
  conclusion: 'success',
  ...overrides,
})
const ci = (overrides) => staging({ event: 'push', ...overrides })
const failures = (n, make) => Array.from({ length: n }, () => make({ conclusion: 'failure' }))

let calls = 0
function run(stagingRuns, ciRuns) {
  const log = join(dir, `gh-${++calls}.log`)
  writeFileSync(log, '')
  const result = spawnSync(process.execPath, [cli, sha], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      RELEASE_PHASE: '',
      RELEASE_BYPASS: 'none',
      FAKE_GH_LOG: log,
      FAKE_STAGING: JSON.stringify(stagingRuns),
      FAKE_CI: JSON.stringify(ciRuns),
    },
  })
  const requests = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  return { ...result, requests }
}

test('唯一成功在后页（预发第 101 条、CI 第 101 条）时逐页读完并放行；请求按提交过滤、不带状态筛选', () => {
  const result = run([...failures(100, staging), staging()], [...failures(100, ci), ci()])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.requests.length, 2)
  for (const args of result.requests) {
    const path = args.find((a) => a.startsWith('repos/'))
    assert.ok(args.includes('--paginate'), args.join(' '))
    assert.ok(path.includes(`head_sha=${sha}`), path)
    assert.ok(!/[?&]status=/.test(path), path)
  }
})

test('同一提交既有失败也有成功时放行', () => {
  const result = run(
    [
      staging({ conclusion: 'failure' }),
      staging({ status: 'in_progress', conclusion: null }),
      staging(),
    ],
    [ci({ conclusion: 'cancelled' }), ci()],
  )
  assert.equal(result.status, 0, result.stderr)
})

test('只有进行中、或状态与结论矛盾（进行中却标成功）时拒绝', () => {
  for (const stagingRuns of [
    [staging({ status: 'in_progress', conclusion: null })],
    [staging({ status: 'queued', conclusion: null })],
    [staging({ status: 'in_progress', conclusion: 'success' })],
  ]) {
    const result = run(stagingRuns, [ci()])
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /no successful Deploy staging run/)
  }
  const ciPending = run([staging()], [ci({ status: 'in_progress', conclusion: null })])
  assert.equal(ciPending.status, 1, ciPending.stderr)
})

test('后页只有其他提交、其他分支或非推送事件的成功时拒绝', () => {
  const stagingOther = run([...failures(100, staging), staging({ head_sha: other })], [ci()])
  assert.equal(stagingOther.status, 1, stagingOther.stderr)
  for (const wrong of [
    { head_sha: other },
    { head_branch: 'feature' },
    { event: 'pull_request' },
  ]) {
    const result = run([staging()], [...failures(100, ci), ci(wrong)])
    assert.equal(result.status, 1, result.stderr)
  }
})
