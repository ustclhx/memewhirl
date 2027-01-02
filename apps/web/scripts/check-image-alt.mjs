// 预渲染页图片替代文字检查：dist/client 下每个 HTML 里的 <img> 都要有 alt，且不为空。
// 空 alt 只给纯装饰图：在 DECORATIVE 登记图片地址与原因，没登记的空 alt 判失败（搜索引擎会当成缺少替代文字）。
// 用法：node scripts/check-image-alt.mjs [dist/client]；`pnpm build` 在预渲染后自动执行。
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMain } from '../../../scripts/lib/is-main.mjs'

/** 允许空 alt 的装饰图：旁边已有同样内容的文字，再写一遍读屏会重复 */
export const DECORATIVE = [
  { src: /^\/obsession\/[a-z-]+\.svg$/, reason: '滑块动画页的角色头像，选项旁有同名可见文字' },
]

function attribute(tag, name) {
  const match = tag.match(
    new RegExp(`\\s${name}(?:=(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=[\\s/>])`),
  )
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : undefined
}

/** 返回一页里有问题的图片；脚本、样式与注释里的文字不算 */
export function imageAltErrors(page, html, decorative = DECORATIVE) {
  const body = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, '')
  return [...body.matchAll(/<img\b(?:"[^"]*"|'[^']*'|[^"'>])*>/g)].flatMap(([tag]) => {
    const src = attribute(tag, 'src') ?? ''
    const alt = attribute(tag, 'alt')
    if (alt?.trim()) return []
    if (alt !== undefined && decorative.some((item) => item.src.test(src))) return []
    return [
      `${page}：图片 ${src} ${alt === undefined ? '没有 alt 属性' : 'alt 为空'}。` +
        '有内容的图写一句描述画面的 alt（文案键放 messages/）；' +
        '纯装饰图写 alt="" 并在 scripts/check-image-alt.mjs 的 DECORATIVE 登记地址与原因',
    ]
  })
}

export function checkImageAlt(clientDir) {
  const pages = readdirSync(clientDir, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.html'))
    .sort()
  return {
    pages,
    errors: pages.flatMap((page) =>
      imageAltErrors(page, readFileSync(join(clientDir, page), 'utf8')),
    ),
  }
}

if (isMain(import.meta.url)) {
  const { pages, errors } = checkImageAlt(process.argv[2] ?? 'dist/client')
  if (pages.length === 0) errors.push('没有找到预渲染页，请先运行 pnpm build')
  for (const error of errors) console.error(error)
  if (errors.length > 0) process.exit(1)
  console.log(`图片替代文字检查通过：${pages.length} 个预渲染页`)
}
