import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkReleaseMemeGeneration, checkReleasePayments } from './check-release-payments.mjs'

const script = fileURLToPath(new URL('./check-release-payments.mjs', import.meta.url))
const fake = 'fake-secret-value-5c1e-do-not-log'

/** 已构建好的生产发布配置：jobs 发布配置按 --env production 选段，web 产物已展开；带 vars 与绑定。 */
function releaseRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-first-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const vars = { SENTRY_ENVIRONMENT: 'production', APP_URL: 'https://example.test' }
  const bindings = {
    r2_buckets: [{ binding: 'FILES', bucket_name: 'files-production' }],
    hyperdrive: [{ binding: 'HYPERDRIVE', id: 'x' }],
  }
  mkdirSync(join(root, 'apps/jobs'), { recursive: true })
  mkdirSync(join(root, 'apps/web/dist/server'), { recursive: true })
  writeFileSync(
    join(root, 'apps/jobs/wrangler.deploy.json'),
    JSON.stringify({
      env: {
        production: {
          vars: { ...vars, R2_FILES_BUCKET: 'files-production' },
          define: {
            __DEPLOY_ENV__: JSON.stringify('production'),
            __MEME_GENERATION__: JSON.stringify('closed'),
          },
          ...bindings,
        },
      },
    }),
  )
  writeFileSync(
    join(root, 'apps/web/dist/server/wrangler.json'),
    JSON.stringify({
      vars: { ...vars, MEME_GENERATION: 'closed' },
      targetEnvironment: 'production',
      ...bindings,
    }),
  )
  const secretFile = (name, values) => {
    const path = join(root, `${name}-secrets.json`)
    writeFileSync(path, JSON.stringify(values), { mode: 0o600 })
    return path
  }
  const files = {
    web: secretFile('web', { BETTER_AUTH_SECRET: fake, SENTRY_DSN: fake }),
    jobs: secretFile('jobs', { MEDIA_WEBHOOK_SECRET: fake, SENTRY_DSN: fake }),
  }
  return { root, files, secretFile }
}

test('release checks the selected Jobs environment and built Web config and binding names', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'release-payment-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const jobs = join(root, 'apps/jobs')
  const web = join(root, 'apps/web')
  mkdirSync(jobs, { recursive: true })
  mkdirSync(join(web, 'dist/server'), { recursive: true })
  const production = { vars: { SENTRY_ENVIRONMENT: 'production' } }
  const webProduction = { ...production, targetEnvironment: 'production' }
  const jobsProduction = { ...production, define: { __DEPLOY_ENV__: JSON.stringify('production') } }
  const writeJobs = (target) =>
    writeFileSync(
      join(jobs, 'wrangler.deploy.json'),
      JSON.stringify({
        vars: { PAYMENT_MODE: 'test' },
        env: { production: target },
      }),
    )
  const writeWeb = (target) =>
    writeFileSync(join(web, 'dist/server/wrangler.json'), JSON.stringify(target))
  writeJobs(production)
  assert.throws(
    () => checkReleasePayments(root, { list: () => ['SENTRY_DSN'] }),
    /build with __DEPLOY_ENV__/,
  )
  writeJobs(jobsProduction)
  for (const targetEnvironment of [undefined, 'staging']) {
    writeWeb({ ...production, targetEnvironment })
    assert.throws(
      () => checkReleasePayments(root, { list: () => ['SENTRY_DSN'] }),
      /rebuild with CLOUDFLARE_ENV=production/,
    )
  }
  writeWeb(webProduction)
  const calls = []
  checkReleasePayments(root, {
    list: (cwd, args) => {
      calls.push([cwd, args])
      return ['BETTER_AUTH_SECRET', 'SENTRY_DSN']
    },
  })
  assert.deepEqual(calls, [
    [jobs, ['--config', 'wrangler.deploy.json', '--env', 'production']],
    [web, ['--config', 'dist/server/wrangler.json']],
  ])
  for (const [app, write] of [
    [jobs, writeJobs],
    [web, writeWeb],
  ]) {
    write({ vars: { SENTRY_ENVIRONMENT: 'staging' } })
    assert.throws(
      () => checkReleasePayments(root, { list: () => ['SENTRY_DSN'] }),
      /requires SENTRY_ENVIRONMENT=production/,
    )
    write({ ...(app === jobs ? jobsProduction : webProduction), keep_vars: true })
    assert.throws(
      () => checkReleasePayments(root, { list: () => ['SENTRY_DSN'] }),
      /disable keep_vars/,
    )
    write(app === jobs ? jobsProduction : webProduction)
    for (const name of ['BILLING_MOCK', 'PAYMENT_MODE', 'SENTRY_ENVIRONMENT']) {
      assert.throws(
        () =>
          checkReleasePayments(root, {
            list: (cwd) => (cwd === app ? [name, 'SENTRY_DSN'] : ['SENTRY_DSN']),
          }),
        /through a binding/,
      )
    }
  }
  assert.throws(
    () =>
      checkReleasePayments(root, {
        list: () => {
          throw new Error('private')
        },
      }),
    /cannot verify production Worker secret names/,
  )
})

test('production deployment checks payment settings after build and before migration even on CI bypass', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/deploy-production.yml', import.meta.url),
    'utf8',
  )
  const steps = workflow.split(/^ {6}- /m)
  const guard = steps.findIndex((step) =>
    step.includes('node "$RELEASE_TOOLS/check-release-payments.mjs"'),
  )
  const build = steps.findIndex((step) => step.startsWith('name: Build web'))
  assert.ok(build >= 0 && guard > build)
  assert.match(steps[build], /^ +CLOUDFLARE_ENV: production$/m)
  assert.doesNotMatch(steps[guard], /^ {8}(?:if|continue-on-error):/m)
  assert.ok(guard < steps.findIndex((step) => step.startsWith('name: Migrate production database')))
})

test('first release takes secret names from the prepared files and never lists the missing Workers', (t) => {
  const { root, files, secretFile } = releaseRoot(t)
  const noRemote = () =>
    assert.fail('first release must not query secrets of Workers that do not exist')
  checkReleasePayments(root, { firstRelease: true, secretFiles: files, list: noRemote })
  // 已有 Worker 时仍查询远端名称
  const listed = []
  checkReleasePayments(root, {
    list: (cwd) => {
      listed.push(cwd)
      return ['SENTRY_DSN']
    },
  })
  assert.equal(listed.length, 2)
  // 首发缺文件或文件损坏：失败且不带内容
  assert.throws(
    () => checkReleasePayments(root, { firstRelease: true, secretFiles: { web: files.web } }),
    /jobs: first release requires the prepared first-release secret file/,
  )
  writeFileSync(files.jobs, `{"MEDIA_WEBHOOK_SECRET": "${fake}", oops`)
  assert.throws(
    () => checkReleasePayments(root, { firstRelease: true, secretFiles: files, list: noRemote }),
    (error) =>
      /cannot read the first-release secret file/.test(error.message) &&
      !error.message.includes(fake),
  )
  // 与最终配置的保留名称、vars、绑定同名：拦住，只报键名
  for (const name of [
    'PAYMENT_MODE',
    'BILLING_MOCK',
    'SENTRY_ENVIRONMENT',
    'APP_VERSION',
    'APP_URL',
    'R2_FILES_BUCKET',
    'FILES',
    'HYPERDRIVE',
  ]) {
    const jobs = secretFile('jobs', { SENTRY_DSN: fake, [name]: fake })
    assert.throws(
      () =>
        checkReleasePayments(root, {
          firstRelease: true,
          secretFiles: { ...files, jobs },
          list: noRemote,
        }),
      (error) =>
        error.message.includes(
          `jobs: first-release secrets must not override deployment settings: ${name}`,
        ) && !error.message.includes(fake),
      name,
    )
  }
})

test('first release payment check passes through the real CLI while Wrangler cannot list missing Workers', (t) => {
  const { root, files } = releaseRoot(t)
  const bin = join(root, 'bin')
  const calls = join(root, 'pnpm-calls')
  mkdirSync(bin)
  // 替身 Wrangler：对不存在的 Worker 列密钥时退出 1（与真实 Wrangler 一致），并记录被调用
  writeFileSync(
    join(bin, 'pnpm'),
    `#!/bin/sh\necho "$@" >> "${calls}"\necho 'This Worker does not exist on your account. [code: 10007]' >&2\nexit 1\n`,
  )
  chmodSync(join(bin, 'pnpm'), 0o755)
  const run = (env) =>
    spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH}`, ...env },
    })
  const first = run({
    FIRST_RELEASE: 'true',
    WEB_SECRETS_FILE: files.web,
    JOBS_SECRETS_FILE: files.jobs,
  })
  assert.equal(first.status, 0, first.stderr)
  assert.equal(existsSync(calls), false)
  // 不是首发时照旧查远端，查不到就拒绝
  const existing = run({ FIRST_RELEASE: '' })
  assert.equal(existing.status, 1)
  assert.match(existing.stderr, /jobs: cannot verify production Worker secret names/)
  assert.ok(existsSync(calls))
})

test('release rejects a production MEME_GENERATION that is missing, misspelled or differs between Workers before migration', (t) => {
  const { root, files } = releaseRoot(t)
  checkReleaseMemeGeneration(root)
  const webPath = join(root, 'apps/web/dist/server/wrangler.json')
  const jobsPath = join(root, 'apps/jobs/wrangler.deploy.json')
  const web = JSON.parse(readFileSync(webPath, 'utf8'))
  const jobs = JSON.parse(readFileSync(jobsPath, 'utf8'))
  const write = (webValue, jobsDefine) => {
    const vars = { ...web.vars }
    if (webValue === undefined) delete vars.MEME_GENERATION
    else vars.MEME_GENERATION = webValue
    writeFileSync(webPath, JSON.stringify({ ...web, vars }))
    const define = { ...jobs.env.production.define }
    if (jobsDefine === undefined) delete define.__MEME_GENERATION__
    else define.__MEME_GENERATION__ = jobsDefine
    writeFileSync(
      jobsPath,
      JSON.stringify({ env: { production: { ...jobs.env.production, define } } }),
    )
  }
  write('open', '"open"')
  checkReleaseMemeGeneration(root)
  write(undefined, undefined)
  assert.throws(() => checkReleaseMemeGeneration(root), /web: production MEME_GENERATION must be/)
  write('clsoed', '"closed"')
  assert.throws(() => checkReleaseMemeGeneration(root), /web: production MEME_GENERATION must be/)
  write('open', '"closed"')
  assert.throws(() => checkReleaseMemeGeneration(root), /web and jobs disagree on MEME_GENERATION/)
  // 命令行入口先于支付与密钥检查失败（不查询远端）
  const run = spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      FIRST_RELEASE: 'true',
      WEB_SECRETS_FILE: files.web,
      JOBS_SECRETS_FILE: files.jobs,
    },
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /web and jobs disagree on MEME_GENERATION/)
})

test('live phase requires runtime SENTRY_DSN on both Workers before migration; testing only warns', (t) => {
  const { root, files, secretFile } = releaseRoot(t)
  for (const phase of [undefined, '', 'live']) {
    assert.throws(
      () =>
        checkReleasePayments(root, {
          phase,
          list: (cwd) => (cwd.endsWith('web') ? [] : ['SENTRY_DSN']),
        }),
      /web: production runtime requires the SENTRY_DSN secret/,
    )
    const jobs = secretFile('jobs', { MEDIA_WEBHOOK_SECRET: fake })
    assert.throws(
      () =>
        checkReleasePayments(root, { phase, firstRelease: true, secretFiles: { ...files, jobs } }),
      /jobs: production runtime requires the SENTRY_DSN secret/,
    )
  }
  const warnings = []
  const summaries = []
  checkReleasePayments(root, {
    phase: 'testing',
    list: () => [],
    warn: (line) => warnings.push(line),
    summary: (line) => summaries.push(line),
  })
  assert.equal(warnings.length, 2)
  assert.ok(warnings.every((line) => line.startsWith('::warning::')))
  assert.equal(summaries.length, 2)
})

test('production payment check receives the first-release decision', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/deploy-production.yml', import.meta.url),
    'utf8',
  )
  const steps = workflow.split(/^ {6}- /m)
  const guard = steps.find((step) =>
    step.includes('node "$RELEASE_TOOLS/check-release-payments.mjs"'),
  )
  assert.match(guard, /^ {10}FIRST_RELEASE: \$\{\{ steps\.rollback\.outputs\.first_release \}\}$/m)
  // 首发文件路径由准备步骤写入 GITHUB_ENV，支付检查在迁移之前
  const prepare = steps.findIndex((step) =>
    step.startsWith('name: Prepare first-release Worker secrets'),
  )
  const check = steps.indexOf(guard)
  assert.ok(prepare > 0 && prepare < check)
})
