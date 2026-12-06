import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkReleasePayments } from './check-release-payments.mjs'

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
  assert.throws(() => checkReleasePayments(root, () => []), /build with __DEPLOY_ENV__/)
  writeJobs(jobsProduction)
  for (const targetEnvironment of [undefined, 'staging']) {
    writeWeb({ ...production, targetEnvironment })
    assert.throws(
      () => checkReleasePayments(root, () => []),
      /rebuild with CLOUDFLARE_ENV=production/,
    )
  }
  writeWeb(webProduction)
  const calls = []
  checkReleasePayments(root, (cwd, args) => {
    calls.push([cwd, args])
    return ['BETTER_AUTH_SECRET']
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
      () => checkReleasePayments(root, () => []),
      /requires SENTRY_ENVIRONMENT=production/,
    )
    write({ ...(app === jobs ? jobsProduction : webProduction), keep_vars: true })
    assert.throws(() => checkReleasePayments(root, () => []), /disable keep_vars/)
    write(app === jobs ? jobsProduction : webProduction)
    for (const name of ['BILLING_MOCK', 'PAYMENT_MODE', 'SENTRY_ENVIRONMENT']) {
      assert.throws(
        () => checkReleasePayments(root, (cwd) => (cwd === app ? [name] : [])),
        /through a binding/,
      )
    }
  }
  assert.throws(
    () =>
      checkReleasePayments(root, () => {
        throw new Error('private')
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
