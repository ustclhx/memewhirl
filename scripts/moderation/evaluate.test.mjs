import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  fixtureConfig,
  fixtureOrder,
} from '../../packages/storage/test/moderation-config.fixture.ts'

const cli = fileURLToPath(new URL('./evaluate.mjs', import.meta.url))
function evaluate(dir, env, ...args) {
  // 子进程只收到本用例的环境；即使误走真实调用也没有服务商凭据。
  return spawnSync(process.execPath, [cli, dir, ...args], { env, encoding: 'utf8' })
}

test('离线评测只用样本夹具，报告不带审核配置', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'moderation-replay-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'mock-config.json'), fixtureConfig)
  const decisions = Object.fromEntries(fixtureOrder.map((field) => [field, false]))
  const message = { content: JSON.stringify({ ...decisions, confidence: 1 }) }
  const fixtures = {}
  for (const category of [
    'cartoon',
    'pet',
    'ordinary_adult',
    'public_figure',
    'uncertain_public_figure',
    'minor',
    'adult',
    'intimate',
  ]) {
    await mkdir(join(dir, category))
    await writeFile(join(dir, category, 'test.jpg'), Buffer.from([255, 216, 255]))
    fixtures[`${category}/test.jpg`] = { choices: [{ message }] }
  }
  await writeFile(join(dir, 'mock-results.json'), JSON.stringify(fixtures))
  const result = evaluate(dir, {
    MODERATION_CONFIG: 'invalid-private-config',
    MODERATION_PROMPT: '',
  })
  assert.equal(result.status, 0, result.stderr)
  const { mode, byCategory, ...summary } = JSON.parse(result.stdout)
  assert.equal(mode, 'mock')
  for (const { decisions } of Object.values(byCategory))
    assert.deepEqual(decisions, { approved: 1 })
  assert.deepEqual(Object.keys(summary).sort(), [
    'approvedSamples',
    'falseBlockRate',
    'falseBlocks',
    'missedCategories',
    'model',
  ])
  assert.doesNotMatch(result.stdout + result.stderr, /minConfidence|invalid-private-config/)
})

test('真实评测缺少或损坏密钥时在准备服务商调用前退出，诊断仅包含密钥名称', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'moderation-live-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'mock-config.json'), fixtureConfig)
  for (const [env, expected] of [
    [{}, 'MODERATION_CONFIG'],
    [
      {
        MODERATION_CONFIG: '{"private-malformed-config"',
        MODERATION_PROMPT: 'private-test-prompt',
      },
      'MODERATION_CONFIG',
    ],
    [{ MODERATION_CONFIG: fixtureConfig }, 'MODERATION_PROMPT'],
  ]) {
    const result = evaluate(dir, env, '--live')
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr.includes(expected))
    assert.doesNotMatch(
      result.stderr,
      /private-malformed-config|private-test-prompt|minConfidence|Cloudflare/,
    )
  }
})
