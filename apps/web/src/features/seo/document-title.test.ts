// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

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

function files(dir: string): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return []
  }
  return entries.flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

it('路由 head 的标题都经 documentTitle() 生成', () => {
  const offenders = roots.flatMap(files).flatMap((path) => {
    const source = readFileSync(path, 'utf8')
    return [...source.matchAll(/\{\s*title:(?!\s*documentTitle\()\s*([^,}\n]+)/g)]
      .filter((match) => /\bmeta\b/.test(source.slice(Math.max(0, match.index - 200), match.index)))
      .map((match) => `${path.slice(repo.length)}: { title: ${match[1]} }`)
  })
  // 修法：meta 里写 { title: documentTitle('页面名') }（apps/web/src/features/seo/document-title.ts）
  expect(offenders).toEqual([])
})
