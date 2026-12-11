// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
// TypeScript 7 的 JS 接口只有 unstable 子路径；用 oxc-parser 的稳定接口按 TS/TSX 语法解析，
// 避免空白/换行误报或二次加工表达式漏检。
import { type Node, parseSync, Visitor } from 'oxc-parser'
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

const E2E_TITLE_FIX =
  "请改为 toHaveTitle(documentTitle(message('文案键')))，后台文字用 adminMessage"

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

/** 剥除括号与类型断言包装，取出真实表达式 */
function unwrapExpression(node: Node): Node {
  let current = node
  for (;;) {
    if (
      current.type === 'ParenthesizedExpression' ||
      current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'TSTypeAssertion'
    ) {
      current = current.expression
      continue
    }
    return current
  }
}

/** 仅当整个实参就是直接调用 documentTitle(...) 时通过，拒绝变量、字面量和外层加工（如 .split() / 拼接） */
function isDirectDocumentTitleCall(node: Node): boolean {
  const inner = unwrapExpression(node)
  return (
    inner.type === 'CallExpression' &&
    inner.callee.type === 'Identifier' &&
    inner.callee.name === 'documentTitle'
  )
}

/** 用 AST 找出源码中所有未直接使用 documentTitle(...) 的 toHaveTitle(...) 调用 */
function findInvalidToHaveTitleCalls(source: string, relPath: string): string[] {
  const parsed = parseSync(relPath, source)
  if (parsed.errors.length > 0) {
    throw new Error(`Failed to parse ${relPath}: ${parsed.errors[0]?.message ?? 'syntax error'}`)
  }
  const offenders: string[] = []
  const visitor = new Visitor({
    CallExpression(node) {
      const { callee } = node
      if (
        callee.type !== 'MemberExpression' ||
        callee.computed ||
        callee.property.type !== 'Identifier' ||
        callee.property.name !== 'toHaveTitle'
      ) {
        return
      }
      const first = node.arguments[0]
      if (first && first.type !== 'SpreadElement' && isDirectDocumentTitleCall(first)) return
      const line = source.slice(0, callee.property.start).split('\n').length
      const snippet = first ? source.slice(first.start, first.end).replace(/\s+/g, ' ').trim() : ''
      offenders.push(`${relPath}:${line}: toHaveTitle(${snippet}) — ${E2E_TITLE_FIX}`)
    },
  })
  visitor.visit(parsed.program)
  return offenders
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

it('端到端标题守卫接受单行与多行直接调用，并拒绝变量和二次加工表达式', () => {
  const valid = [
    "await expect(page).toHaveTitle(documentTitle(message('sample_key')))",
    'await expect(page).toHaveTitle(',
    "  documentTitle(adminMessage('sample_key', 'zh')),",
    ')',
    "// 注释里的 expect(page).toHaveTitle('ignored') 不算",
  ].join('\n')
  expect(findInvalidToHaveTitleCalls(valid, 'apps/web/e2e/sample.spec.ts')).toEqual([])

  const invalid = [
    'const title = "x"',
    'await expect(page).toHaveTitle(title)',
    "await expect(page).toHaveTitle(documentTitle(message('sample_key')).split(' | ')[0])",
    "await expect(page).toHaveTitle(documentTitle(message('sample_key')) + ' extra')",
  ].join('\n')
  expect(findInvalidToHaveTitleCalls(invalid, 'apps/web/e2e/sample.spec.ts')).toEqual([
    `apps/web/e2e/sample.spec.ts:2: toHaveTitle(title) — ${E2E_TITLE_FIX}`,
    `apps/web/e2e/sample.spec.ts:3: toHaveTitle(documentTitle(message('sample_key')).split(' | ')[0]) — ${E2E_TITLE_FIX}`,
    `apps/web/e2e/sample.spec.ts:4: toHaveTitle(documentTitle(message('sample_key')) + ' extra') — ${E2E_TITLE_FIX}`,
  ])
})

// 端到端直接写页面名、经变量传期望或对返回值再裁切时，站名后缀一改就要等夜间全量测试才发现
it('端到端核对标签页标题时都直接使用 documentTitle() 取期望值', () => {
  const offenders = ['e2e', 'e2e-live']
    .flatMap((dir) => files(join(repo, 'apps/web', dir), true))
    .flatMap((path) =>
      findInvalidToHaveTitleCalls(readFileSync(path, 'utf8'), path.slice(repo.length)),
    )
  expect(offenders).toEqual([])
})
