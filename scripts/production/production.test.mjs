import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { projectOptions, wranglerConfig } from '../create-project.mjs'
import { entryFixture } from '../lib/entry-fixture.mjs'
import { checkRelease } from './check-release.mjs'
import {
  checkEnvs,
  checkFileStorageVars,
  checkMemeGeneration,
  checkSiteVars,
  parseJsonc,
  parsePlausibleSites,
  resolvePlausibleSite,
  wranglerEnvProblems,
} from './check-wrangler-envs.mjs'
import {
  configRequired,
  escapeCommandData,
  FIRST_RELEASE_REQUIRED,
  prepareFirstReleaseSecrets,
} from './first-release-secrets.mjs'
import { stagingPresence } from './staging-presence.mjs'
import {
  buildChecks,
  keyTables,
  migrationCount,
  PRODUCTION_PG_MAJOR,
  pgEnv,
  verifyRestore,
} from './verify-restore.mjs'

/** 只验证单项规则的最小 web 配置：三个环境都带 RL_SHARE_CARD（namespace_id 各不相同）与版本元数据绑定。 */
const shareCardLimit = (namespace_id) => [
  { name: 'RL_SHARE_CARD', namespace_id, simple: { limit: 30, period: 60 } },
]
const versionMetadata = { binding: 'CF_VERSION_METADATA' }

const wrangler = (app) =>
  parseJsonc(readFileSync(new URL(`../../apps/${app}/wrangler.jsonc`, import.meta.url), 'utf8'))

/**
 * 跨环境规则用的完整独立 web 夹具（顶层、staging、production 齐全），不读本仓库配置：
 * 不带预发的衍生项目同样能跑这些用例。
 */
const webFixture = () => {
  const env = (suffix, { kv, hyperdrive, namespace, vars }) => ({
    kv_namespaces: [{ binding: 'CACHE', id: kv }],
    hyperdrive: [{ binding: 'HYPERDRIVE', id: hyperdrive }],
    queues: { producers: [{ binding: 'EMAIL_QUEUE', queue: `acme-email${suffix}` }] },
    ratelimits: shareCardLimit(namespace),
    // main 起 web 每个环境都要声明版本元数据绑定（check-wrangler-envs REQUIRED_VERSION_METADATA）
    version_metadata: { binding: 'CF_VERSION_METADATA' },
    vars,
  })
  return {
    ...env('', {
      kv: 'a'.repeat(32),
      hyperdrive: 'b'.repeat(32),
      namespace: '1',
      vars: { UI_PREVIEW: 'true' },
    }),
    env: {
      staging: env('-staging', {
        kv: 'c'.repeat(32),
        hyperdrive: 'd'.repeat(32),
        namespace: '2',
        vars: { APP_URL: 'https://staging.acme.example', UI_PREVIEW: 'true' },
      }),
      production: env('-production', {
        kv: 'e'.repeat(32),
        hyperdrive: '1'.repeat(32),
        namespace: '3',
        // 本项目生产必须标记 SENTRY_ENVIRONMENT=production（checkProductionPaymentVars）
        vars: { SENTRY_ENVIRONMENT: 'production', APP_URL: 'https://acme.example' },
      }),
    },
  }
}

test('JSONC parser keeps // inside strings and drops comments and trailing commas', () => {
  assert.deepEqual(parseJsonc('{ "url": "https://a.b", // c\n "x": [1, 2,], /* d */ }'), {
    url: 'https://a.b',
    x: [1, 2],
  })
})

test('real web and jobs configs keep production aligned with staging', () => {
  for (const app of ['web', 'jobs']) assert.deepEqual(checkEnvs(app, wrangler(app)), [])
  assert.deepEqual(checkFileStorageVars(wrangler('web'), wrangler('jobs')), [])
})

test('web production route must be the real custom domain matching APP_URL', () => {
  const withRoute = (pattern) => {
    const config = structuredClone(wrangler('web'))
    config.env.production.routes = pattern === null ? [] : [{ pattern, custom_domain: true }]
    return checkEnvs('web', config)
  }
  assert.deepEqual(withRoute('memewhirl.com'), [])
  assert.ok(withRoute('configure-production-domain.invalid').some((p) => p.includes('placeholder')))
  assert.ok(withRoute('acme.example').some((p) => p.includes('placeholder')))
  assert.ok(withRoute('www.memewhirl.com').some((p) => p.includes('does not match APP_URL')))
  assert.ok(withRoute(null).some((p) => p.includes('no routes')))
})

test('real configs: staging open, production open or closed, web and jobs agree', () => {
  const web = wrangler('web')
  const jobs = wrangler('jobs')
  for (const environment of ['staging', 'production'])
    assert.deepEqual(
      checkMemeGeneration(environment, web.env[environment].vars, jobs.env[environment]),
      [],
    )
  assert.equal(web.env.staging.vars.MEME_GENERATION, 'open')
  assert.equal(jobs.env.staging.define.__MEME_GENERATION__, '"open"')
})

test('production MEME_GENERATION must be open or closed and the same in web and jobs', () => {
  const jobs = (value) => ({
    define: {
      __DEPLOY_ENV__: '"production"',
      ...(value === undefined ? {} : { __MEME_GENERATION__: value }),
    },
  })
  for (const value of ['open', 'closed'])
    assert.deepEqual(
      checkMemeGeneration('production', { MEME_GENERATION: value }, jobs(JSON.stringify(value))),
      [],
    )
  // 生产漏设：两端都报
  assert.deepEqual(checkMemeGeneration('production', {}, jobs(undefined)), [
    'web: production MEME_GENERATION must be "open" or "closed"',
    'jobs: production define __MEME_GENERATION__ must be "open" or "closed"',
  ])
  // 拼错
  assert.deepEqual(
    checkMemeGeneration('production', { MEME_GENERATION: 'clsoed' }, jobs('"closed"')),
    [
      'web: production MEME_GENERATION must be "open" or "closed"',
      'production: web and jobs disagree on MEME_GENERATION (clsoed / closed)',
    ],
  )
  // 不是字符串字面量的 define
  assert.deepEqual(
    checkMemeGeneration('production', { MEME_GENERATION: 'closed' }, jobs('closed')),
    [
      'jobs: production define __MEME_GENERATION__ must be "open" or "closed"',
      'production: web and jobs disagree on MEME_GENERATION (closed / (invalid))',
    ],
  )
  // 两端不一致
  assert.deepEqual(
    checkMemeGeneration('production', { MEME_GENERATION: 'open' }, jobs('"closed"')),
    ['production: web and jobs disagree on MEME_GENERATION (open / closed)'],
  )
  // 预发只要求一致（运行时预发设了也只认 open）
  assert.deepEqual(checkMemeGeneration('staging', {}, {}), [])
  assert.deepEqual(checkMemeGeneration('staging', { MEME_GENERATION: 'open' }, {}), [
    'staging: web and jobs disagree on MEME_GENERATION (open / (unset))',
  ])
})

test('jobs signs file downloads with the same R2 account and bucket vars as web', () => {
  const web = wrangler('web')
  const jobs = wrangler('jobs')
  for (const environment of ['staging', 'production'])
    assert.equal(
      jobs.env[environment].vars.R2_FILES_BUCKET,
      jobs.env[environment].r2_buckets.find((item) => item.binding === 'FILES').bucket_name,
    )
  const without = structuredClone(jobs)
  delete without.env.production.vars.R2_ACCOUNT_ID
  delete without.env.production.vars.R2_FILES_BUCKET
  assert.deepEqual(checkFileStorageVars(web, without), [
    'jobs: env.production must declare R2_ACCOUNT_ID for file signing',
    'jobs: env.production must declare R2_FILES_BUCKET for file signing',
    'production: web and jobs disagree on R2_FILES_BUCKET (memewhirl-files-production / )',
  ])
  const otherBucket = structuredClone(jobs)
  otherBucket.env.staging.vars.R2_FILES_BUCKET = 'memewhirl-files'
  assert.deepEqual(checkFileStorageVars(web, otherBucket), [
    'jobs: env.staging R2_FILES_BUCKET must equal the FILES bucket memewhirl-files-staging',
    'staging: web and jobs disagree on R2_FILES_BUCKET (memewhirl-files-staging / memewhirl-files)',
  ])
})

test('Web 与 Jobs 的生产目标必须显式标记 production，不得声明模拟开关，支付模式只能不设或 live', () => {
  for (const app of ['web', 'jobs']) {
    const config = wrangler(app)
    const vars = config.env.production.vars
    for (const label of ['staging', undefined]) {
      vars.SENTRY_ENVIRONMENT = label
      assert.ok(
        checkEnvs(app, config).includes(
          `${app}: production requires SENTRY_ENVIRONMENT=production`,
        ),
      )
    }
    vars.SENTRY_ENVIRONMENT = 'production'
    for (const [key, value] of Object.entries({
      BILLING_MOCK: '',
      MEDIA_MOCK: 'disabled',
      AI_FAULT_INJECTION: 'disabled',
      AUTH_OAUTH_PENDING: 'google',
      UI_PREVIEW: 'true',
    })) {
      vars[key] = value
      assert.deepEqual(checkEnvs(app, config), [`${app}: production must not set ${key}`])
      delete vars[key]
    }
    vars.PAYMENT_MODE = 'live'
    assert.deepEqual(checkEnvs(app, config), [])
    for (const mode of ['test', '', 'LIVE']) {
      vars.PAYMENT_MODE = mode
      assert.deepEqual(checkEnvs(app, config), [
        `${app}: production PAYMENT_MODE must be live or unset`,
      ])
    }
    delete vars.PAYMENT_MODE
    assert.deepEqual(checkEnvs(app, config), [])
  }
})

test('模拟收款预检按构建目标和测试支付模式判断，监控标签不影响结果', () => {
  for (const app of ['web', 'jobs']) {
    const config = wrangler(app)
    const target = config.env.staging
    const guard = () =>
      checkEnvs(app, config).filter((message) => message.includes('BILLING_MOCK requires'))
    target.vars.BILLING_MOCK = 'enabled'
    for (const label of [undefined, 'production']) {
      target.vars.SENTRY_ENVIRONMENT = label
      target.vars.PAYMENT_MODE = 'test'
      assert.deepEqual(guard(), [])
    }
    for (const mode of [undefined, 'live']) {
      target.vars.PAYMENT_MODE = mode
      assert.equal(guard().length, 1)
    }
    target.vars.PAYMENT_MODE = 'test'
    target.vars.SENTRY_ENVIRONMENT = 'staging'
    if (app === 'jobs') {
      for (const define of [undefined, '"production"', '"preview"', 'malformed']) {
        target.define.__DEPLOY_ENV__ = define
        assert.equal(guard().length, 1)
      }
    } else {
      config.env.preview = target
      assert.equal(guard().length, 1)
    }
  }
})

test('自托管生产 Compose 不透传模拟收款开关', () => {
  const compose = readFileSync(
    new URL('../../deploy/selfhost/compose.yaml', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(
    compose,
    /^\s*(?:-\s*)?BILLING_MOCK\b/m,
    'Remove BILLING_MOCK from the self-hosted Compose environment',
  )
})

test('cross-environment fixture is clean before any change', () => {
  assert.deepEqual(checkEnvs('web', webFixture()), [])
})

test('production drift, staging reuse and forbidden vars are reported', () => {
  const config = webFixture()
  const production = config.env.production
  production.kv_namespaces = []
  config.env.staging.hyperdrive[0].id = 'f'.repeat(32)
  production.hyperdrive[0].id = config.env.staging.hyperdrive[0].id
  production.queues.producers[0].queue = 'email-staging'
  const problems = checkEnvs('web', config)
  assert.ok(problems.includes('web: production is missing binding kv:CACHE'))
  assert.ok(problems.some((line) => line.includes('reuses staging resource id')))
  assert.ok(problems.includes('web: production references staging value email-staging'))
})

test('a project without staging compares production bindings with the top level', () => {
  // 本项目顶层（本地开发）不声明 Workers AI 绑定，模拟去掉预发时按线上环境补上
  const withoutStaging = (app) => {
    const config = wrangler(app)
    delete config.env.staging
    if (config.env.production.ai && !config.ai) config.ai = config.env.production.ai
    return config
  }
  for (const app of ['web', 'jobs']) assert.deepEqual(checkEnvs(app, withoutStaging(app)), [])
  const config = withoutStaging('web')
  config.env.production.kv_namespaces = []
  config.env.production.vars.AI_FAULT_INJECTION = 'enabled'
  const problems = checkEnvs('web', config)
  assert.ok(
    problems.includes(
      'web: production is missing binding kv:CACHE (compared with top-level; this project has no staging)',
    ),
  )
  assert.ok(problems.includes('web: production must not set AI_FAULT_INJECTION'))
  assert.ok(!problems.some((line) => /staging is missing|env\.staging/.test(line)))
  // 不带预发时版本元数据绑定照样逐环境检查：production 漏声明 CF_VERSION_METADATA 要失败（drop-derived-staging 1.7）
  const noVersion = withoutStaging('web')
  delete noVersion.env.production.version_metadata
  assert.deepEqual(checkEnvs('web', noVersion), [
    'web: production must declare "version_metadata": { "binding": "CF_VERSION_METADATA" }',
  ])
  const web = wrangler('web')
  const jobs = wrangler('jobs')
  delete web.env.staging
  delete jobs.env.staging
  assert.deepEqual(checkSiteVars(web, jobs), [])
  delete web.env.production
  assert.deepEqual(checkEnvs('web', web), ['web: env.production is required'])
})

test('without staging, production rules still apply: no workers.dev, no -staging names, valid site maps', () => {
  const config = webFixture()
  delete config.env.staging
  assert.deepEqual(checkEnvs('web', config), [])
  const production = config.env.production
  production.queues.producers[0].queue = 'acme-email-staging'
  production.vars.APP_URL = 'https://acme-web.example.workers.dev'
  production.vars.PLAUSIBLE_SITES = 'acme.example'
  production.vars.PVUV_SITES = 'acme.example=site_a,'
  production.vars.PVUV_SITE = 'a b'
  const problems = checkEnvs('web', config)
  assert.ok(problems.includes('web: production references staging value acme-email-staging'))
  assert.ok(
    problems.includes(
      'web: production references staging value https://acme-web.example.workers.dev',
    ),
  )
  assert.ok(problems.some((line) => line.startsWith('web: env.production PLAUSIBLE_SITES ')))
  assert.ok(problems.some((line) => line.startsWith('web: env.production PVUV_SITES ')))
  assert.ok(problems.includes('web: env.production PVUV_SITE "a b" is not a valid site id'))
  assert.ok(!problems.some((line) => /staging and production share|env\.staging/.test(line)))
})

test('generator placeholder ids shared by staging and production are not staging reuse', () => {
  const config = webFixture()
  const placeholder = `${'0'.repeat(24)}00000003`
  config.env.staging.kv_namespaces[0].id = placeholder
  config.env.production.kv_namespaces[0].id = placeholder
  assert.deepEqual(checkEnvs('web', config), [])
  // 真实 ID 复用仍然报告
  config.env.staging.hyperdrive[0].id = 'f'.repeat(32)
  config.env.production.hyperdrive[0].id = config.env.staging.hyperdrive[0].id
  assert.ok(checkEnvs('web', config).some((line) => line.includes('reuses staging resource id')))
})

test('web declares RL_SHARE_CARD in every environment with its own namespace', () => {
  for (const environment of ['top-level', 'staging', 'production']) {
    const config = webFixture()
    const env = environment === 'top-level' ? config : config.env[environment]
    env.ratelimits = env.ratelimits.filter((item) => item.name !== 'RL_SHARE_CARD')
    // production 缺少时同时触发绑定集合不一致，这里只断言本条规则。
    assert.ok(
      checkEnvs('web', config).includes(`web: ${environment} is missing ratelimit RL_SHARE_CARD`),
    )
  }
  const shared = webFixture()
  const card = shared.env.staging.ratelimits.find((item) => item.name === 'RL_SHARE_CARD')
  card.namespace_id = shared.ratelimits.find((item) => item.name === 'RL_SHARE_CARD').namespace_id
  assert.ok(
    checkEnvs('web', shared).some((line) =>
      line.includes(`namespace_id ${card.namespace_id} is shared by top-level RL_SHARE_CARD`),
    ),
  )
})

test('web declares CF_VERSION_METADATA in every environment, checked one by one', () => {
  const envOf = (config, environment) =>
    environment === 'top-level' ? config : config.env[environment]
  const message = (environment) =>
    `web: ${environment} must declare "version_metadata": { "binding": "CF_VERSION_METADATA" }`
  // 环境列表取自实际配置：模板带 staging，新生成的衍生项目默认没有 env.staging
  const named = Object.keys(wrangler('web').env)
  assert.ok(named.includes('production'))
  // 单个环境漏绑（含顶层）
  for (const environment of ['top-level', ...named]) {
    const config = wrangler('web')
    delete envOf(config, environment).version_metadata
    assert.ok(checkEnvs('web', config).includes(message(environment)), environment)
  }
  // 各环境同时漏绑、同时错绑：环境互比看不出来，逐环境核对要报出（无预发时即 production 单独漏绑、错绑）
  const missing = wrangler('web')
  const wrong = wrangler('web')
  for (const environment of named) {
    delete missing.env[environment].version_metadata
    wrong.env[environment].version_metadata = { binding: 'VERSION' }
  }
  for (const config of [missing, wrong]) {
    const problems = checkEnvs('web', config)
    for (const environment of named) assert.ok(problems.includes(message(environment)), environment)
  }
  // jobs 不要求
  assert.deepEqual(checkEnvs('jobs', wrangler('jobs')), [])
})

test('an unterminated block comment is a parse error, not a hang', () => {
  // 旧实现在这里死循环，同进程里的断言等不到结果：放进子进程并限时
  const module = new URL('./check-wrangler-envs.mjs', import.meta.url).href
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { parseJsonc } from ${JSON.stringify(module)}
try { parseJsonc('{ "name": "web" } /* tail'); console.log('parsed') }
catch (error) { console.log(error.name + ': ' + error.message) }`,
    ],
    { encoding: 'utf8', timeout: 5_000 },
  )
  assert.equal(result.signal, null, '解析未闭合注释超时')
  assert.match(result.stdout, /SyntaxError: Unterminated \/\* comment/)
})

test('check-wrangler-envs fails on a config that cannot be parsed instead of passing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrangler-envs-'))
  try {
    for (const app of ['web', 'jobs']) {
      await mkdir(join(root, 'apps', app), { recursive: true })
      await writeFile(join(root, 'apps', app, 'wrangler.jsonc'), JSON.stringify(wrangler(app)))
    }
    assert.deepEqual(wranglerEnvProblems(root), [])
    await writeFile(join(root, 'apps/web/wrangler.jsonc'), '{ "name": "web", ')
    assert.match(
      wranglerEnvProblems(root).join(),
      /web: apps\/web\/wrangler\.jsonc cannot be parsed/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('production jobs must declare a Cron profile that matches its triggers', () => {
  const missing = wrangler('jobs')
  delete missing.env.production.vars.CRON_PROFILE
  assert.ok(
    checkEnvs('jobs', missing).includes(
      'jobs: production CRON_PROFILE must be declared as reduced or default',
    ),
  )
  // 换成另一档独有的触发器，按当前档位断言不一致（开放收款后生产为 default）
  const mismatch = wrangler('jobs')
  const profile = mismatch.env.production.vars.CRON_PROFILE
  mismatch.env.production.triggers.crons = [profile === 'default' ? '*/30 * * * *' : '*/5 * * * *']
  assert.ok(
    checkEnvs('jobs', mismatch).includes(
      `jobs: production crons do not match CRON_PROFILE=${profile}`,
    ),
  )
})

test('jobs 各构建环境独立注入部署标识，避免生产产物误开模拟', () => {
  const jobs = wrangler('jobs')
  for (const [name, config] of Object.entries({ development: jobs, ...jobs.env })) {
    assert.equal(
      config.define?.__DEPLOY_ENV__,
      JSON.stringify(name),
      `请在 jobs 的 ${name} 配置中用 define 写入部署环境名`,
    )
  }
})

const sha = 'a'.repeat(40)

function run(overrides = {}) {
  const lines = []
  const deps = {
    isOnMain: async () => true,
    stagingRuns: async () => [{ head_sha: sha, status: 'completed', conclusion: 'success' }],
    ciRuns: async () => [
      {
        head_sha: sha,
        head_branch: 'main',
        event: 'push',
        status: 'completed',
        conclusion: 'success',
      },
    ],
    write: (line) => lines.push(line),
    ...overrides,
  }
  const target = 'sha' in overrides ? overrides.sha : sha
  return checkRelease(target, deps).then((code) => ({ code, lines }))
}

test('accepts a main commit with a successful staging deployment', async () => {
  const { code, lines } = await run()
  assert.equal(code, 0)
  assert.match(lines[0], /deployed to staging/)
})

test('rejects a commit that is not on main before querying staging runs', async () => {
  let queried = false
  const { code, lines } = await run({
    isOnMain: async () => false,
    stagingRuns: async () => {
      queried = true
      return []
    },
  })
  assert.equal(code, 1)
  assert.equal(queried, false)
  assert.match(lines[0], /not on main/)
})

test('rejects a commit without a successful staging deployment of the same SHA', async () => {
  const other = 'b'.repeat(40)
  for (const runs of [
    [],
    [{ head_sha: sha, status: 'completed', conclusion: 'failure' }],
    [{ head_sha: other, status: 'completed', conclusion: 'success' }],
    [{ head_sha: sha, status: 'in_progress', conclusion: null }],
  ]) {
    const { code, lines } = await run({ stagingRuns: async () => runs })
    assert.equal(code, 1)
    assert.match(lines[0], /no successful Deploy staging run/)
  }
})

test('a repository without staging releases main commits that passed CI without querying staging', async () => {
  let queried = false
  const { code, lines } = await run({
    hasStaging: false,
    stagingRuns: async () => {
      queried = true
      return []
    },
  })
  assert.equal(code, 0)
  assert.equal(queried, false)
  assert.match(lines[0], /has no staging deployment/)
})

test('a repository without staging still rejects commits off main or with failed CI', async () => {
  assert.equal((await run({ hasStaging: false, isOnMain: async () => false })).code, 1)
  const failed = await run({
    hasStaging: false,
    phase: 'live',
    ciRuns: async () => [
      {
        head_sha: sha,
        head_branch: 'main',
        event: 'push',
        status: 'completed',
        conclusion: 'failure',
      },
    ],
  })
  assert.equal(failed.code, 1)
})

test('stagingPresence: 完整有预发、完整无预发都能判断，只删了一部分（半残）报错', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-staging-'))
  const layout = async ({ workflow, web, jobs }) => {
    await rm(root, { recursive: true, force: true })
    for (const [app, staging] of [
      ['web', web],
      ['jobs', jobs],
    ]) {
      await mkdir(join(root, 'apps', app), { recursive: true })
      const env = { production: { vars: {} }, ...(staging ? { staging: { vars: {} } } : {}) }
      // 带注释的 JSONC，与真实配置同一种写法
      await writeFile(
        join(root, 'apps', app, 'wrangler.jsonc'),
        `// ${app}\n${JSON.stringify({ env })}\n`,
      )
    }
    await mkdir(join(root, '.github/workflows'), { recursive: true })
    if (workflow) await writeFile(join(root, '.github/workflows/deploy-staging.yml'), 'name: x\n')
  }
  try {
    await layout({ workflow: true, web: true, jobs: true })
    assert.equal(stagingPresence(root), true)
    await layout({ workflow: false, web: false, jobs: false })
    assert.equal(stagingPresence(root), false)
    // 只删了工作流：两份配置还带 env.staging
    await layout({ workflow: false, web: true, jobs: true })
    assert.throws(
      () => stagingPresence(root),
      /预发配置不完整：有 apps\/web\/wrangler\.jsonc env\.staging、apps\/jobs\/wrangler\.jsonc env\.staging，缺 \.github\/workflows\/deploy-staging\.yml/,
    )
    // 只删了一份配置里的预发
    await layout({ workflow: true, web: true, jobs: false })
    assert.throws(() => stagingPresence(root), /缺 apps\/jobs\/wrangler\.jsonc env\.staging/)
    // 本仓库自身三者一致
    assert.doesNotThrow(() => stagingPresence())
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('rejects abbreviated or malformed SHAs', async () => {
  for (const value of [undefined, '', 'abc1234', 'z'.repeat(40)]) {
    const { code } = await run({ sha: value })
    assert.equal(code, 1)
  }
})

test('backup probe client and restore check follow the production Postgres major version', () => {
  // backup.sh 先用探测镜像读服务器版本：探测客户端不得低于生产主版本，否则连版本都读不出
  const backup = readFileSync(new URL('./backup.sh', import.meta.url), 'utf8')
  const probe = /PROBE_IMAGE=\$\{BACKUP_PG_PROBE_IMAGE:-postgres:(\d+)\}/.exec(backup)
  assert.ok(probe, 'backup.sh must declare the probe image')
  assert.ok(
    Number(probe[1]) >= PRODUCTION_PG_MAJOR,
    'raise the backup probe image to the production major',
  )
  // 运维手册 §1 写明的生产主版本与常量一致
  const runbook = readFileSync(
    new URL('../../docs/runbooks/production-neon.md', import.meta.url),
    'utf8',
  )
  assert.match(runbook, new RegExp(`创建独立项目 \\S+、Postgres ${PRODUCTION_PG_MAJOR}`))
  assert.match(
    buildChecks({ expectedMigrations: 1 })[0].sql,
    new RegExp(`>= ${PRODUCTION_PG_MAJOR * 10000}`),
  )
})

test('restore checks compare migrations with the journal and add role checks only on request', () => {
  assert.equal(migrationCount(JSON.stringify({ entries: [{}, {}, {}] })), 3)
  const base = buildChecks({ expectedMigrations: 16 })
  assert.deepEqual(
    base.map((check) => check.name),
    ['pg_version', 'migrations', 'business_tables', 'constraints', 'credits_balance'],
  )
  assert.match(base[0].sql, />= 180000/)
  assert.match(base[1].sql, /count\(\*\) = 16 FROM drizzle\.__drizzle_migrations/)
  assert.deepEqual(
    buildChecks({ expectedMigrations: 16, roles: true })
      .slice(-2)
      .map((check) => check.name),
    ['roles', 'role_permissions'],
  )
})

test('restore connection is split into PG env vars', () => {
  assert.deepEqual(pgEnv('postgresql://ro%40x:p%2Fw@db.example:6543/saas?sslmode=require'), {
    PGHOST: 'db.example',
    PGPORT: '6543',
    PGUSER: 'ro@x',
    PGPASSWORD: 'p/w',
    PGDATABASE: 'saas',
    PGSSLMODE: 'require',
  })
})

test('restore verification fails when any check is false and never prints credentials', () => {
  const lines = []
  const code = verifyRestore({
    url: 'postgresql://readonly:secret-pw@db.example/saas',
    write: (line) => lines.push(line),
    run: (sql) => {
      if (sql.startsWith('SELECT count(*) FROM public')) return { ok: true, value: '7' }
      if (sql.includes('credit_ledger')) return { ok: true, value: 'f' }
      return { ok: true, value: 't' }
    },
  })
  assert.equal(code, 1)
  assert.ok(lines.includes('{"check":"credits_balance","ok":false}'))
  assert.equal(lines.filter((line) => line.includes('"rows":7')).length, keyTables.length)
  assert.ok(lines.every((line) => !line.includes('secret-pw') && !line.includes('db.example')))
})

test('production requires successful main push CI in addition to staging', async () => {
  const { code } = await run({ ciRuns: async () => [] })
  assert.equal(code, 1)
})

test('testing CI bypass still requires main ancestry and staging success', async () => {
  assert.equal((await run({ phase: 'testing', isOnMain: async () => false })).code, 1)
  assert.equal((await run({ phase: 'testing', stagingRuns: async () => [] })).code, 1)
})

test('site vars: staging must not share production site settings, web and jobs must agree', () => {
  const env = (vars) => ({
    ratelimits: shareCardLimit('1'),
    version_metadata: versionMetadata,
    env: {
      staging: { vars, ratelimits: shareCardLimit('2'), version_metadata: versionMetadata },
      production: {
        vars: {
          SENTRY_ENVIRONMENT: 'production',
          APP_URL: 'https://a.example',
          PLAUSIBLE_DOMAIN: 'a',
        },
        ratelimits: shareCardLimit('3'),
        version_metadata: versionMetadata,
      },
    },
  })
  assert.match(checkEnvs('web', env({ APP_URL: 'https://a.example' })).join(), /share APP_URL/)
  assert.match(
    checkEnvs('web', env({ APP_URL: 'https://s.example', PLAUSIBLE_DOMAIN: 'a' })).join(),
    /share PLAUSIBLE_DOMAIN/,
  )
  assert.deepEqual(
    checkEnvs('web', env({ APP_URL: 'https://s.example', PLAUSIBLE_DOMAIN: 'a-staging' })),
    [],
  )
  const web = env({ APP_URL: 'https://s.example', PLAUSIBLE_DOMAIN: 'a-staging' })
  assert.deepEqual(checkSiteVars(web, web), [])
  assert.match(
    checkSiteVars(web, env({ APP_URL: 'https://s.example', PLAUSIBLE_DOMAIN: 'other' })).join(),
    /disagree on PLAUSIBLE_DOMAIN/,
  )
})

// 与 @memewhirl/config 的 analytics.test.ts 读取同一份用例，门禁与运行时解析不能各自漂移。
const sitesCases = JSON.parse(
  readFileSync(
    new URL('../../packages/config/src/plausible-sites.cases.json', import.meta.url),
    'utf8',
  ),
).cases
for (const item of sitesCases)
  test(`PLAUSIBLE_SITES shared case: ${item.name}`, () => {
    const parsed = parsePlausibleSites(item.raw)
    if (item.error) {
      assert.ok(parsed.error)
      return
    }
    assert.deepEqual(parsed, { sites: item.sites })
    for (const [host, fallback, expected] of item.resolve ?? [])
      assert.equal(resolvePlausibleSite(parsed.sites, fallback, host), expected)
  })

test('site vars: PLAUSIBLE_SITES must parse, stay apart across environments and match in web/jobs', () => {
  const config = (staging, production) => ({
    ratelimits: shareCardLimit('1'),
    version_metadata: versionMetadata,
    env: {
      staging: {
        vars: { APP_URL: 'https://s.example', ...staging },
        ratelimits: shareCardLimit('2'),
        version_metadata: versionMetadata,
      },
      production: {
        vars: { SENTRY_ENVIRONMENT: 'production', APP_URL: 'https://a.example', ...production },
        ratelimits: shareCardLimit('3'),
        version_metadata: versionMetadata,
      },
    },
  })
  const production = { PLAUSIBLE_SITES: 'a.example=a,b.example=b' }
  assert.deepEqual(checkEnvs('web', config({}, production)), [])
  assert.deepEqual(
    checkEnvs('web', config({ PLAUSIBLE_SITES: 's.a.example=a-staging' }, production)),
    [],
  )
  assert.match(
    checkEnvs('web', config({ PLAUSIBLE_SITES: 's.example=b' }, production)).join(),
    /share Plausible site b/,
  )
  // staging 兜底等于生产映射里的 site，同样串站。
  assert.match(
    checkEnvs('web', config({ PLAUSIBLE_DOMAIN: 'a' }, production)).join(),
    /share Plausible site a/,
  )
  assert.match(
    checkEnvs('web', config({ PLAUSIBLE_SITES: 'x.example=a' }, { PLAUSIBLE_DOMAIN: 'a' })).join(),
    /share Plausible site a/,
  )
  for (const bad of ['a.example', '=a', 'a.example=a,'])
    assert.match(
      checkEnvs('web', config({}, { PLAUSIBLE_SITES: bad })).join(),
      /env\.production PLAUSIBLE_SITES/,
    )
  const web = config({}, production)
  assert.deepEqual(checkSiteVars(web, web), [])
  assert.match(
    checkSiteVars(web, config({}, { PLAUSIBLE_SITES: 'a.example=a' })).join(),
    /production: web and jobs disagree on PLAUSIBLE_SITES/,
  )
})

test('pvuv vars: PVUV_SITES must parse, PVUV_SITE must be one id, staging and production never share a site (add-growth-autoprovision 3.3)', () => {
  const config = (staging, production) => ({
    ratelimits: shareCardLimit('1'),
    version_metadata: versionMetadata,
    env: {
      staging: {
        vars: { APP_URL: 'https://s.example', ...staging },
        ratelimits: shareCardLimit('2'),
        version_metadata: versionMetadata,
      },
      production: {
        vars: { SENTRY_ENVIRONMENT: 'production', APP_URL: 'https://a.example', ...production },
        ratelimits: shareCardLimit('3'),
        version_metadata: versionMetadata,
      },
    },
  })
  // 未配置（空值）时不报任何问题
  assert.deepEqual(
    checkEnvs('web', config({ PVUV_SITE: '', PVUV_SITES: '' }, { PVUV_SITE: '', PVUV_SITES: '' })),
    [],
  )
  const production = { PVUV_SITES: 'a.example=site_a,www.b.example=site_b' }
  assert.deepEqual(checkEnvs('web', config({ PVUV_SITE: 'site_staging' }, production)), [])
  assert.deepEqual(checkEnvs('web', config({}, { PVUV_SITE: 'site_a' })), [])
  assert.match(
    checkEnvs('web', config({ PVUV_SITE: 'site_b' }, production)).join(),
    /staging and production share pvuv site site_b/,
  )
  assert.match(
    checkEnvs('web', config({ PVUV_SITES: 's.example=site_a' }, production)).join(),
    /share pvuv site site_a/,
  )
  assert.match(
    checkEnvs('web', config({ PVUV_SITE: 'site_x' }, { PVUV_SITE: 'site_x' })).join(),
    /share pvuv site site_x/,
  )
  for (const bad of ['a.example', '=a', 'a.example=a,', 'a.example=a,a.example=b'])
    assert.match(
      checkEnvs('web', config({}, { PVUV_SITES: bad })).join(),
      /env\.production PVUV_SITES/,
    )
  assert.match(
    checkEnvs('web', config({ PVUV_SITE: 'a b' }, {})).join(),
    /env\.staging PVUV_SITE "a b" is not a valid site id/,
  )
  // 本仓库配置：staging 不统计，生产不设兜底（映射值由 growth:provision 写入，生成的新项目为空，这里不写死）
  const web = wrangler('web')
  assert.equal(web.env.production.vars.PVUV_SITE, '')
  assert.equal(web.env.staging.vars.PVUV_SITE, '')
  assert.equal(web.env.staging.vars.PVUV_SITES, '')
  assert.deepEqual(checkEnvs('web', web), [])
})

test('create-project 不把来源项目的 pvuv site 带进新项目（单站与多站）', () => {
  const source = JSON.stringify(
    {
      env: {
        staging: {
          vars: { APP_URL: 'https://staging.source.example', PVUV_SITE: '', PVUV_SITES: '' },
        },
        production: {
          vars: {
            APP_URL: 'https://source.example',
            PVUV_SITE: 'site_fallback',
            PVUV_SITES: 'source.example=site_a,www.other.example=site_b',
          },
        },
      },
    },
    null,
    2,
  )
  const generated = wranglerConfig(
    source,
    projectOptions({ name: 'other-site', domain: 'other.example' }),
    'web',
  )
  const values = [...generated.matchAll(/"PVUV_SITES?"\s*:\s*"([^"]*)"/g)].map((match) => match[1])
  assert.equal(values.length, 4)
  assert.deepEqual(new Set(values), new Set(['']))
})

test('UI_PREVIEW opens /dev/ui in development and staging only (add-ui-design-system D6)', () => {
  const config = wrangler('web')
  assert.equal(config.vars.UI_PREVIEW, 'true')
  if (config.env.staging) assert.equal(config.env.staging.vars.UI_PREVIEW, 'true')
  assert.equal('UI_PREVIEW' in config.env.production.vars, false)
  assert.equal('UI_PREVIEW' in (wrangler('jobs').env.production.vars ?? {}), false)
})

test('production web build bakes the deploy environment that disables staging-only switches', () => {
  const vite = readFileSync(new URL('../../apps/web/vite.config.ts', import.meta.url), 'utf8')
  assert.match(vite, /__DEPLOY_ENV__: JSON\.stringify\(\s*process\.env\.CLOUDFLARE_ENV/)
  const workflow = readFileSync(
    new URL('../../.github/workflows/deploy-production.yml', import.meta.url),
    'utf8',
  )
  const build = workflow.slice(workflow.indexOf('- name: Build web'))
  assert.match(build.slice(0, build.indexOf('\n      - ', 1)), /CLOUDFLARE_ENV: production/)
})

test('first production release uploads Worker secrets with the first deploy, before which nothing pre-creates the Workers', () => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/deploy-production.yml', import.meta.url),
    'utf8',
  )
  const step = (name) => {
    const start = workflow.indexOf(`- name: ${name}`)
    assert.ok(start > 0, name)
    const next = workflow.indexOf('\n      - ', start + 1)
    return workflow.slice(start, next === -1 ? undefined : next)
  }
  // 首发判定在迁移和部署之前，首发时才准备密钥文件，缺密钥在迁移前失败
  const order = [
    'Check rollback schema compatibility against running production',
    'Prepare first-release Worker secrets',
    'Migrate production database',
    'Deploy built jobs',
    'Deploy built web',
    'Remove first-release secret files',
  ].map((name) => workflow.indexOf(`- name: ${name}`))
  // 每个步骤都必须存在（删掉或改名会得到 -1），且按此顺序
  for (const index of order) assert.ok(index > 0)
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  )
  assert.match(
    step('Prepare first-release Worker secrets'),
    /if: steps\.rollback\.outputs\.first_release == 'true'/,
  )
  assert.match(step('Deploy built jobs'), /--secrets-file "\$JOBS_SECRETS_FILE"/)
  assert.match(step('Deploy built web'), /--secrets-file "\$WEB_SECRETS_FILE"/)
  assert.match(step('Remove first-release secret files'), /if: always\(\)/)
  // 生产 runbook 不得再要求首发前用 secret put 预设密钥（会先建出空 Worker）
  const runbook = readFileSync(
    new URL('../../docs/runbooks/production-neon.md', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(runbook, /首次发布前完成 secret/)
})

const fakeSecret = 'fake-secret-value-7f3a91c2-do-not-log'
const validSecrets = (worker, extra = {}) =>
  JSON.stringify({
    ...Object.fromEntries(
      // jobs 生产配置走 Resend 发信时 RESEND_API_KEY 也必需（configRequired）
      [
        ...FIRST_RELEASE_REQUIRED[worker],
        ...(worker === 'jobs' ? ['RESEND_API_KEY'] : []),
        'SENTRY_DSN',
      ].map((name) => [name, `${fakeSecret}-${name}`]),
    ),
    ...extra,
  })
/** 用仓库真实的 wrangler.jsonc（目标提交的部署配置）跑首发准备步骤，收集输出与写出的文件。 */
function runFirstRelease(env) {
  const lines = []
  const files = []
  const summaries = []
  const code = prepareFirstReleaseSecrets(
    { RUNNER_TEMP: '/tmp/runner', GITHUB_ENV_WRITE: () => {}, ...env },
    {
      root: fileURLToPath(new URL('../../', import.meta.url)),
      write: (line) => lines.push(line),
      writeFile: (path, data, options) => files.push({ path, data, options }),
      summary: (line) => summaries.push(line),
    },
  )
  return { code, lines, files, summaries }
}

/**
 * 按 GitHub runner 处理 stdout 的方式回放：按 \r、\n、\r\n 分行（StreamReader.ReadLine），
 * 去掉开头空白后以 ::add-mask:: 开头的行是掩码命令（不显示），数据依次还原 %0D、%0A、%25 并登记，
 * 多行掩码再逐行（去首尾空白、跳过空行）登记；其余行可见。
 */
function replayRunner(output) {
  const masks = new Set()
  const visible = []
  for (const line of output.split(/\r\n|\r|\n/)) {
    const command = line.trimStart()
    if (command.startsWith('::add-mask::')) {
      const data = command
        .slice('::add-mask::'.length)
        .replaceAll('%0D', '\r')
        .replaceAll('%0A', '\n')
        .replaceAll('%25', '%')
      if (!data.trim()) continue
      masks.add(data)
      for (const part of data.split(/[\r\n]+/)) if (part.trim()) masks.add(part.trim())
    } else visible.push(line)
  }
  return { masks, visible }
}

test('first-release secrets: multi-line values are escaped and masked line by line, never visible in the log', () => {
  const values = {
    real: 'fake-line-one-aa11\nfake-line-two-bb22',
    blank: 'fake-head-cc33\n\n\nfake-tail-dd44\n',
    crlf: 'fake-crlf-one-ee55\r\nfake-crlf-two-ff66\r\n',
    cr: 'fake-cr-one-gg77\rfake-cr-two-hh88',
    literal: 'fake-literal-ii99%0Afake-after-jj00%25%0D',
    indented: '  fake-indent-kk11\n\tfake-indent-ll22  ',
  }
  const result = runFirstRelease({
    WEB_SECRETS: validSecrets('web', {
      MODERATION_PROMPT: values.real,
      MEME_PROMPTS: values.blank,
      MULTILINE_CRLF: values.crlf,
      MULTILINE_CR: values.cr,
    }),
    JOBS_SECRETS: validSecrets('jobs', {
      LITERAL_ESCAPES: values.literal,
      INDENTED: values.indented,
    }),
  })
  assert.equal(result.code, 0)
  const { masks, visible } = replayRunner(result.lines.map((line) => `${line}\n`).join(''))
  // 每个值都原样登记为掩码（字面量 %0A 不能被还原成换行）
  for (const value of Object.values(values)) assert.ok(masks.has(value), JSON.stringify(value))
  const fragments = Object.values(values).flatMap((value) =>
    value
      .split(/[\r\n]+/)
      .map((part) => part.trim())
      .filter(Boolean),
  )
  for (const fragment of fragments) {
    assert.ok(!visible.some((line) => line.includes(fragment)), `visible: ${fragment}`)
    // 之后的步骤逐行打印这些值时也会被遮住
    assert.ok(masks.has(fragment), `not masked: ${fragment}`)
  }
  for (const fragment of ['fake-literal-ii99', 'fake-after-jj00'])
    assert.ok(!visible.some((line) => line.includes(fragment)))
  assert.equal(escapeCommandData('%0A\r\n%'), '%250A%0D%0A%25')
})

test('first-release secrets: names reserved by the deployment configuration are rejected before migration', () => {
  for (const [worker, name] of [
    ['web', 'PAYMENT_MODE'],
    ['web', 'BILLING_MOCK'],
    ['web', 'SENTRY_ENVIRONMENT'],
    ['web', 'APP_VERSION'],
    ['web', 'APP_URL'],
    ['web', 'TURNSTILE_SITE_KEY'],
    ['web', 'R2_FILES_BUCKET'],
    ['web', 'FILES'],
    ['web', 'AI'],
    ['web', 'RL_AUTH'],
    ['web', 'AI_MEDIA_WORKFLOW'],
    ['jobs', 'PAYMENT_MODE'],
    ['jobs', 'CRON_PROFILE'],
    ['jobs', 'R2_ACCOUNT_ID'],
    ['jobs', 'HYPERDRIVE'],
    ['jobs', 'EVENTS_DLQ'],
  ]) {
    const result = runFirstRelease({
      WEB_SECRETS:
        worker === 'web' ? validSecrets('web', { [name]: fakeSecret }) : validSecrets('web'),
      JOBS_SECRETS:
        worker === 'jobs' ? validSecrets('jobs', { [name]: fakeSecret }) : validSecrets('jobs'),
    })
    assert.equal(result.code, 1, name)
    assert.equal(result.files.length, 0, name)
    assert.ok(
      result.lines.every((line) => !line.includes(fakeSecret.slice(0, 12))),
      name,
    )
    assert.ok(
      result.lines.some(
        (line) => line.startsWith('::error::') && line.includes('reserved') && line.endsWith(name),
      ),
      name,
    )
  }
  // 项目允许的可选密钥照常上传
  const optional = runFirstRelease({
    WEB_SECRETS: validSecrets('web', {
      RESEND_API_KEY: fakeSecret,
      INDEXNOW_KEY: fakeSecret,
      BOOTSTRAP_ADMIN_EMAILS: fakeSecret,
      FAL_KEY: fakeSecret,
    }),
    JOBS_SECRETS: validSecrets('jobs', {
      RESEND_API_KEY: fakeSecret,
      AI_GATEWAY_TOKEN: fakeSecret,
    }),
  })
  assert.equal(optional.code, 0)
  assert.equal(optional.files.length, 2)
})

test('first-release secrets: key names are validated before they reach any diagnostic', () => {
  for (const name of [
    `BAD\n::warning::${fakeSecret}`,
    `${fakeSecret} with spaces`,
    `X%0A${fakeSecret}`,
    `1${fakeSecret.replaceAll('-', '_')}`,
  ]) {
    const result = runFirstRelease({
      WEB_SECRETS: validSecrets('web', { [name]: '' }),
      JOBS_SECRETS: validSecrets('jobs'),
    })
    assert.equal(result.code, 1)
    assert.equal(result.files.length, 0)
    assert.ok(
      result.lines.every((line) => !line.includes(fakeSecret.slice(0, 12))),
      name,
    )
    assert.ok(result.lines.every((line) => !line.includes('\n')))
    assert.ok(result.lines.some((line) => /1 key\(s\) that are not valid/.test(line)))
  }
})

test('first-release secrets: jobs needs file signing and media callback secrets, not the auth secret', () => {
  assert.equal(FIRST_RELEASE_REQUIRED.jobs.includes('BETTER_AUTH_SECRET'), false)
  for (const name of ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'MEDIA_WEBHOOK_SECRET']) {
    const jobs = JSON.parse(validSecrets('jobs'))
    delete jobs[name]
    const result = runFirstRelease({
      WEB_SECRETS: validSecrets('web'),
      JOBS_SECRETS: JSON.stringify(jobs),
    })
    assert.equal(result.code, 1, name)
    assert.ok(result.lines.some((line) => line.includes(`missing required secrets: ${name}`)))
  }
})

test('first-release secrets: jobs sending mail through Resend in production requires RESEND_API_KEY', () => {
  // 仓库生产配置：jobs 的 EMAIL_TRANSPORT=resend
  const jobs = JSON.parse(validSecrets('jobs'))
  delete jobs.RESEND_API_KEY
  const result = runFirstRelease({
    WEB_SECRETS: validSecrets('web'),
    JOBS_SECRETS: JSON.stringify(jobs),
  })
  assert.equal(result.code, 1)
  assert.equal(result.files.length, 0)
  assert.ok(result.lines.some((line) => line.includes('missing required secrets: RESEND_API_KEY')))
  // 规则本身：只有 EMAIL_TRANSPORT=resend 时才要求
  assert.deepEqual(configRequired({ vars: { EMAIL_TRANSPORT: 'resend' } }), ['RESEND_API_KEY'])
  assert.deepEqual(configRequired({ vars: { EMAIL_TRANSPORT: 'log' } }), [])
  assert.deepEqual(configRequired({ vars: {} }), [])
})

test('first-release secrets: live phase requires SENTRY_DSN in both JSON files, testing warns and summarizes', () => {
  const withoutSentry = (worker) => {
    const values = JSON.parse(validSecrets(worker))
    delete values.SENTRY_DSN
    return JSON.stringify(values)
  }
  for (const phase of [undefined, '', 'live'])
    for (const worker of ['web', 'jobs']) {
      const result = runFirstRelease({
        RELEASE_PHASE: phase,
        WEB_SECRETS: worker === 'web' ? withoutSentry('web') : validSecrets('web'),
        JOBS_SECRETS: worker === 'jobs' ? withoutSentry('jobs') : validSecrets('jobs'),
      })
      assert.equal(result.code, 1, `${phase} ${worker}`)
      assert.equal(result.files.length, 0)
      assert.ok(result.lines.some((line) => line.includes('missing required secrets: SENTRY_DSN')))
    }
  const testing = runFirstRelease({
    RELEASE_PHASE: 'testing',
    WEB_SECRETS: withoutSentry('web'),
    JOBS_SECRETS: withoutSentry('jobs'),
  })
  assert.equal(testing.code, 0)
  assert.equal(testing.files.length, 2)
  assert.equal(testing.lines.filter((line) => line.startsWith('::warning::')).length, 2)
  assert.equal(testing.summaries.length, 2)
})

test('first-release secrets: invalid input fails before migration without echoing any value', () => {
  const fake = fakeSecret
  const valid = (worker) => validSecrets(worker)
  const run = runFirstRelease
  const leaks = (lines) =>
    lines.some((line) => line.includes(fake) || line.includes(fake.slice(0, 12)))

  // 正常：两份都合法，先注册掩码，再写 600 文件
  const ok = run({ WEB_SECRETS: valid('web'), JOBS_SECRETS: valid('jobs') })
  assert.equal(ok.code, 0)
  assert.equal(ok.files.length, 2)
  for (const file of ok.files) assert.equal(file.options.mode, 0o600)
  assert.ok(ok.lines.every((line) => line.startsWith('::add-mask::')))

  for (const [label, web] of [
    ['缺失', ''],
    ['不是 JSON（带值片段）', `{"BETTER_AUTH_SECRET": "${fake}", oops`],
    ['数组', `["${fake}"]`],
    ['数值', JSON.stringify({ ...JSON.parse(valid('web')), TURNSTILE_SECRET_KEY: 12345 })],
    ['null', JSON.stringify({ ...JSON.parse(valid('web')), GOOGLE_CLIENT_ID: null })],
    ['空字符串', JSON.stringify({ ...JSON.parse(valid('web')), GOOGLE_CLIENT_SECRET: '  ' })],
    ['缺必需项', JSON.stringify({ BETTER_AUTH_SECRET: fake })],
  ]) {
    const result = run({ WEB_SECRETS: web, JOBS_SECRETS: valid('jobs') })
    assert.equal(result.code, 1, label)
    assert.equal(result.files.length, 0, label)
    assert.ok(
      result.lines.every((line) => line.startsWith('::error::')),
      label,
    )
    assert.equal(leaks(result.lines), false, label)
    assert.ok(
      result.lines.some((line) => line.includes('PRODUCTION_WEB_SECRETS_JSON')),
      label,
    )
  }
})

test('发布命令入口按真实文件布局决定是否查预发：有预发要求预发成功，无预发只查 CI，半残停下', () => {
  const sha = 'b'.repeat(40)
  const success = JSON.stringify({
    head_sha: sha,
    head_branch: 'main',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
  })
  const scripts = [
    'scripts/lib/is-main.mjs',
    'scripts/deploy/resources-lib.mjs',
    // 本项目的配置检查导入模拟收款判断（packages/config）
    'packages/config/src/billing-mock.ts',
    'packages/config/src/deploy-env.ts',
    'scripts/production/check-wrangler-envs.mjs',
    'scripts/production/staging-presence.mjs',
    'scripts/production/release-policy.mjs',
    'scripts/production/check-release.mjs',
  ]
  // 替身 gh：按查询的工作流返回对应运行记录；替身 git：提交都在 main 上
  const bins = {
    gh: 'case "$*" in *deploy-staging.yml*) printf "%s" "$STAGING_RUNS" ;; *) printf "%s" "$CI_RUNS" ;; esac',
    git: 'exit 0',
  }
  const release = (staging, runs) => {
    const fixture = entryFixture({ staging, scripts, bins })
    try {
      const result = fixture.run('scripts/production/check-release.mjs', [sha], {
        GITHUB_REPOSITORY: 'acme/app',
        RELEASE_PHASE: 'live',
        RELEASE_BYPASS: 'none',
        STAGING_RUNS: runs.staging ?? '',
        CI_RUNS: runs.ci ?? '',
      })
      return { ...result, queried: fixture.calls().filter((line) => line.startsWith('gh ')) }
    } finally {
      rmSync(fixture.root, { recursive: true, force: true })
    }
  }

  const full = release('full', { staging: success, ci: success })
  assert.equal(full.code, 0, full.out)
  assert.ok(full.queried.some((line) => line.includes('deploy-staging.yml')))
  const fullWithoutStaging = release('full', { ci: success })
  assert.equal(fullWithoutStaging.code, 1, fullWithoutStaging.out)
  assert.match(fullWithoutStaging.out, /no successful Deploy staging run/)

  const none = release('none', { ci: success })
  assert.equal(none.code, 0, none.out)
  assert.match(none.out, /no staging deployment/)
  assert.ok(!none.queried.some((line) => line.includes('deploy-staging.yml')))
  assert.ok(none.queried.some((line) => line.includes('ci.yml')))
  assert.equal(release('none', {}).code, 1)

  const half = release('half', { staging: success, ci: success })
  assert.notEqual(half.code, 0)
  assert.match(half.out, /预发配置不完整/)
  assert.deepEqual(half.queried, [])
})
