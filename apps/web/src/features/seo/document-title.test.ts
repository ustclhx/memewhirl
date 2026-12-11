// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { templateConfig } from '../../server/template-config.ts'
import { documentTitle } from './document-title.ts'

// 标签页标题的写法守卫：路由 head 里的 `{ title: … }` 一律经 documentTitle() 生成，
// 内页标题都带产品名（「Billing | MemeWhirl」），不会再出现只有「Sign in」「Generate media」的标题。
// 走 pageHead() 的公开页由 metadata.ts 统一调用 documentTitle，不在路由文件里写 title 元素。
const repo = fileURLToPath(new URL('../../../../../', import.meta.url))
const roots = [
  join(repo, 'apps/web/src/routes'),
  ...readdirSync(join(repo, 'plugins')).flatMap((id) => [
    join(repo, 'plugins', id, 'routes'),
    join(repo, 'plugins', id, 'src'),
  ]),
]

function files(dir: string, includeTests = false): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return []
  }
  return entries.flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory())
      return name === 'node_modules' ? [] : files(path, includeTests)
    return /\.tsx?$/.test(name) && (includeTests || !/\.test\.tsx?$/.test(name)) ? [path] : []
  })
}

it('路由 head 的标题都经 documentTitle() 生成', () => {
  const sources = roots.flatMap((dir) => files(dir))
  const offenders = sources.flatMap((path) => {
    const source = readFileSync(path, 'utf8')
    return [...source.matchAll(/\{\s*title:(?!\s*documentTitle\()\s*([^,}\n]+)/g)]
      .filter((match) => /\bmeta\b/.test(source.slice(Math.max(0, match.index - 200), match.index)))
      .map((match) => `${path.slice(repo.length)}: { title: ${match[1]} }`)
  })
  // 修法：meta 里写 { title: documentTitle('页面名') }（apps/web/src/features/seo/document-title.ts）
  expect(offenders).toEqual([])
})

it('documentTitle 为短标题附加站名后缀，省略时只返回站名，过长时不重复附加', () => {
  const brand = templateConfig.app.name
  expect(documentTitle()).toBe(brand)
  expect(documentTitle('Sample page')).toBe(`Sample page | ${brand}`)
  expect(documentTitle('示例页')).toBe(`示例页 | ${brand}`)
  const longTitle = 'A'.repeat(80)
  expect(documentTitle(longTitle)).toBe(longTitle)
})

// 端到端直接写页面名或经变量传期望时，站名后缀一改就要等夜间全量测试才发现
it('端到端核对标签页标题时都直接使用 documentTitle() 取期望值', () => {
  const fix = "请改为 toHaveTitle(documentTitle(message('文案键')))，后台文字用 adminMessage"
  const offenders = ['e2e', 'e2e-live']
    .flatMap((dir) => files(join(repo, 'apps/web', dir), true))
    .flatMap((path) => {
      const source = readFileSync(path, 'utf8')
      const rel = path.slice(repo.length)
      return [...source.matchAll(/\.toHaveTitle\(\s*(?!documentTitle\()([^\n)]+)/g)].map(
        (match) => {
          const line = source.slice(0, match.index).split('\n').length
          return `${rel}:${line}: toHaveTitle(${match[1]?.trim()}) — ${fix}`
        },
      )
    })
  expect(offenders).toEqual([])
})
