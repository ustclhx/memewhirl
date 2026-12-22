import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkObsessionBundle } from './check-obsession-bundle.mjs'

// 反向验证（审查要求）：静态导入、启动时立即 import()、启动 Worker 与梗页体积超额都要判失败
let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

const page = '<html><script type="module" src="/assets/entry.js"></script></html>'
const map = (source: string) => JSON.stringify({ version: 3, sources: [source], mappings: '' })

function fixture(files: Record<string, string>) {
  dir = mkdtempSync(join(tmpdir(), 'obsession-bundle-'))
  mkdirSync(join(dir, 'assets'))
  const base: Record<string, string> = {
    'index.html': page,
    'head-bop-animation.html': page,
    'obsession-animation.html': page,
    'assets/entry.js': 'import("./tree.js");',
    'assets/tree.js': 'export const routes=[]',
    'assets/tree.js.map': map('../../src/routes/obsession-animation.tsx'),
  }
  for (const [path, content] of Object.entries({ ...base, ...files }))
    writeFileSync(join(dir, path), content)
  return dir
}

const baselines = { 'head-bop-animation.html': 1_000_000 }

describe('滑块动画页包检查', () => {
  it('启动脚本只有路由登记与纯数据模块时通过', () => {
    expect(checkObsessionBundle(fixture({}), baselines).errors).toEqual([])
  })

  it('静态导入滑块器时失败，并按 sourcemap 指出模块', () => {
    const { errors } = checkObsessionBundle(
      fixture({
        'assets/entry.js': 'import "./studio.js";import("./tree.js");',
        'assets/studio.js': 'export const x=1',
        'assets/studio.js.map': map('../../src/features/obsession/ui/studio.tsx'),
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('src/features/obsession/ui/studio.tsx'))).toBe(
      true,
    )
  })

  it('水合入口立即 import() 滑块器时失败', () => {
    const { errors } = checkObsessionBundle(
      fixture({
        'assets/entry.js': 'import("./tree.js");import("./scene.js");',
        'assets/scene.js': 'export const x=1',
        'assets/scene.js.map': map('../../src/features/obsession/scene.ts'),
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('src/features/obsession/scene.ts'))).toBe(true)
  })

  it('启动时创建 GIF Worker 时失败', () => {
    const { errors } = checkObsessionBundle(
      fixture({
        'assets/tree.js': 'new Worker(new URL("/assets/gif.worker-x.js",import.meta.url))',
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('"gif.worker"'))).toBe(true)
  })

  it('本页启动脚本带上导出代码时失败', () => {
    const own = '<html><script type="module" src="/assets/own.js"></script></html>'
    const { errors } = checkObsessionBundle(
      fixture({
        'obsession-animation.html': own,
        'assets/own.js': 'new MediaRecorder(s,{videoBitsPerSecond:5e6})',
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('obsession-animation.html'))).toBe(true)
  })

  it('梗页首屏脚本比基准多出 1 KiB 以上时失败', () => {
    const { errors } = checkObsessionBundle(fixture({}), { 'head-bop-animation.html': -2000 })
    expect(errors.some((error) => error.includes('超过 1024 B'))).toBe(true)
  })
})
