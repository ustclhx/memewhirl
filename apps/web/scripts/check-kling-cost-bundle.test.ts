import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkKlingCostBundle } from './check-kling-cost-bundle.mjs'

// 反向验证：旧页（含滑块动画页）带上费率或计算器、体积超额都要判失败；启动脚本追踪本身由
// check-obsession-bundle.test.ts 覆盖
let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

const page = (entry: string) =>
  `<html><script type="module" src="/assets/${entry}.js"></script></html>`
const map = (source: string) => JSON.stringify({ version: 3, sources: [source], mappings: '' })

function fixture(files: Record<string, string> = {}) {
  dir = mkdtempSync(join(tmpdir(), 'kling-cost-bundle-'))
  mkdirSync(join(dir, 'assets'))
  const base: Record<string, string> = {
    'index.html': page('entry'),
    'obsession-animation.html': page('own'),
    'kling-4-5-cost.html': page('entry'),
    'assets/entry.js': 'import("./tree.js");',
    'assets/own.js': 'import("./tree.js");',
    'assets/tree.js': 'export const routes=[]',
    'assets/tree.js.map': map('../../src/features/kling-cost/seo.ts'),
  }
  for (const [path, content] of Object.entries({ ...base, ...files }))
    writeFileSync(join(dir, path), content)
  return dir
}

const baselines = { 'index.html': 1_000_000, 'obsession-animation.html': 1_000_000 }

describe('Kling 成本页包检查', () => {
  it('旧页启动脚本只有路由登记与纯数据模块时通过', () => {
    expect(checkKlingCostBundle(fixture(), baselines).errors).toEqual([])
  })

  it('滑块动画页启动脚本带上费率表时失败，并指出页面与模块', () => {
    const { errors } = checkKlingCostBundle(
      fixture({
        'assets/own.js': 'import "./rates.js";',
        'assets/rates.js': 'export const x=1',
        'assets/rates.js.map': map('../../src/features/kling-cost/rates.ts'),
      }),
      baselines,
    )
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('obsession-animation.html')
    expect(errors[0]).toContain('src/features/kling-cost/rates.ts')
  })

  it('没有 sourcemap 时按代码特征识别', () => {
    const { errors } = checkKlingCostBundle(
      fixture({ 'assets/tree.js': 'const u="https://docs.venice.ai/models/x"' }),
      baselines,
    )
    expect(errors.some((error) => error.startsWith('index.html'))).toBe(true)
  })

  it('旧页首屏脚本比基准多出 1 KiB 以上、或缺少本页时失败', () => {
    expect(
      checkKlingCostBundle(fixture(), { 'index.html': -2000 }).errors.some((error) =>
        error.includes('超过 1024 B'),
      ),
    ).toBe(true)
    rmSync(join(dir, 'kling-4-5-cost.html'))
    expect(checkKlingCostBundle(dir, baselines).errors).toHaveLength(1)
  })
})
