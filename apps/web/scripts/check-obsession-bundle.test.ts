import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkObsessionBundle } from './check-obsession-bundle.mjs'

// 反向验证（审查要求）：静态导入、启动时立即 import()（含二级与 Vite 预加载）、启动 Worker（含改名后的）
// 与梗页体积超额都要判失败；放在函数里才执行的 import() 不算启动脚本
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

  it('启动时二级立即 import() 滑块器时失败，函数里才执行的 import() 不算', () => {
    const scene = {
      'assets/scene.js': 'export const x=1',
      'assets/scene.js.map': map('../../src/features/obsession/scene.ts'),
    }
    const nested = checkObsessionBundle(
      fixture({ ...scene, 'assets/tree.js': 'export const routes=[];import("./scene.js");' }),
      baselines,
    )
    expect(nested.errors.some((error) => error.includes('src/features/obsession/scene.ts'))).toBe(
      true,
    )
    const lazy = checkObsessionBundle(
      fixture({
        ...scene,
        'assets/tree.js':
          'export const routes=[{load:()=>import("./scene.js")}];function save(){return import(`./scene.js`)}' +
          ';export const click=async function(){await import("./scene.js")};button.onclick=click' +
          ';export const lazy=function*(){yield import("./scene.js")}();' +
          'export const later=async function*(){await import("./scene.js")}();',
      }),
      baselines,
    )
    expect(lazy.errors).toEqual([])
  })

  it('启动时 Vite 预加载带上滑块器依赖时失败', () => {
    const { errors } = checkObsessionBundle(
      fixture({
        'assets/tree.js':
          'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/scene.js","assets/a.css"])))=>i.map(i=>d[i]);' +
          'p(()=>import("./other.js").then(e=>e.x),__vite__mapDeps([0,1]));',
        'assets/other.js': 'export const x=1',
        'assets/scene.js': 'export const x=1',
        'assets/scene.js.map': map('../../src/features/obsession/scene.ts'),
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('src/features/obsession/scene.ts'))).toBe(true)
  })

  it('启动脚本创建改名后的 GIF Worker 时按 sourcemap 失败', () => {
    const { errors } = checkObsessionBundle(
      fixture({
        'assets/tree.js': 'new Worker(new URL("/assets/foo.js",import.meta.url),{type:"module"})',
        'assets/foo.js': 'onmessage=()=>{}',
        'assets/foo.js.map': map('../../src/features/obsession/gif.worker.ts'),
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('src/features/obsession/gif.worker.ts'))).toBe(
      true,
    )
  })

  it('启动时立即调用的异步包装里 import() 滑块器时失败', () => {
    for (const code of [
      '(async () => await import("./scene.js"))()',
      '(async()=>{await import("./scene.js")})();',
      '(async function(){await import("./scene.js")})();',
      '!async function(){await import("./scene.js")}();',
      'export const eager=async function(){await import("./scene.js")}();',
    ]) {
      const { errors } = checkObsessionBundle(
        fixture({
          'assets/tree.js': code,
          'assets/scene.js': 'export const x=1',
          'assets/scene.js.map': map('../../src/features/obsession/scene.ts'),
        }),
        baselines,
      )
      expect(
        errors.some((error) => error.includes('src/features/obsession/scene.ts')),
        code,
      ).toBe(true)
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('启动脚本用字面量地址创建 Worker 时按 sourcemap 失败', () => {
    const { errors } = checkObsessionBundle(
      fixture({
        'assets/tree.js': 'new Worker("/assets/foo.js")',
        'assets/foo.js': 'onmessage=()=>{}',
        'assets/foo.js.map': map('../../src/features/obsession/gif.worker.ts'),
      }),
      baselines,
    )
    expect(errors.some((error) => error.includes('src/features/obsession/gif.worker.ts'))).toBe(
      true,
    )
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
