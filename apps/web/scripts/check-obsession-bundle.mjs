// 滑块动画页包检查（openspec add-obsession-animation tasks 5.3）：首页与各梗落地页的首屏脚本（HTML 列出的脚本
// 及其静态 import 闭包）里不得出现滑块器、画面素材、导出与 GIF 编码代码；它们只随 /obsession-animation
// 路由分包与点击保存时的 import() 加载。同时打印各页首屏脚本 gzip，供发版前后对比。
// 用法：node scripts/check-obsession-bundle.mjs [dist/client]；`pnpm build` 在首页包检查后自动执行。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { isMain } from '../../../scripts/lib/is-main.mjs'
import { htmlScripts, staticClosure } from './check-home-bundle.mjs'

/** 滑块器代码特征：输入框 id、画面关键帧字段、GIF 编码 Worker 与导出代码 */
const STUDIO_MARKERS = ['obsession-letter', 'irisFill', 'gif.worker']

/** 只应在点击保存时加载的导出代码：视频码率参数与 gifenc 写入的循环扩展块 */
export const EXPORT_MARKERS = ['videoBitsPerSecond', 'NETSCAPE2.0']

/** 不得带入滑块器的预渲染页：首页与各梗落地页 */
export const GUARDED_PAGES = [
  'index.html',
  'ai-dance-generator.html',
  'ai-hug-generator.html',
  'ai-sway-dance.html',
  'head-bop-animation.html',
]

export const OBSESSION_PAGE = 'obsession-animation.html'

export function pageScripts(clientDir, page, markers = [...STUDIO_MARKERS, ...EXPORT_MARKERS]) {
  const html = readFileSync(join(clientDir, page), 'utf8')
  const files = staticClosure(clientDir, htmlScripts(html))
  let gzipBytes = 0
  const violations = []
  for (const asset of files) {
    const code = readFileSync(join(clientDir, asset))
    gzipBytes += gzipSync(code, { level: 9 }).length
    const text = code.toString('utf8')
    for (const marker of markers) if (text.includes(marker)) violations.push({ asset, marker })
  }
  return { files, gzipBytes, violations }
}

if (isMain(import.meta.url)) {
  const clientDir = resolve(process.argv[2] ?? join(dirname(process.argv[1]), '../dist/client'))
  if (!existsSync(join(clientDir, OBSESSION_PAGE))) {
    console.error(`滑块动画页包检查失败：找不到预渲染页 ${OBSESSION_PAGE}`)
    process.exit(1)
  }
  for (const page of GUARDED_PAGES) {
    if (!existsSync(join(clientDir, page))) {
      console.error(`滑块动画页包检查失败：找不到预渲染页 ${page}（改了梗页地址时同步本文件）`)
      process.exitCode = 1
      continue
    }
    const { files, gzipBytes, violations } = pageScripts(clientDir, page)
    console.log(`  ${page}：首屏 ${files.length} 个脚本，gzip ${gzipBytes} B`)
    if (violations.length === 0) continue
    console.error(
      `滑块动画页包检查失败：${page} 的首屏脚本带入了滑块器代码。入口链接用独立模块（ui/home-link.tsx），` +
        '不要从旧页静态导入 features/obsession 的界面、画面或导出模块',
    )
    for (const { asset, marker } of violations) console.error(`  - ${asset} 含 "${marker}"`)
    process.exitCode = 1
  }
  const own = pageScripts(clientDir, OBSESSION_PAGE, EXPORT_MARKERS)
  console.log(`  ${OBSESSION_PAGE}：首屏 ${own.files.length} 个脚本，gzip ${own.gzipBytes} B`)
  if (own.violations.length > 0) {
    console.error('滑块动画页包检查失败：导出与 GIF 编码代码应在点击保存时用 import() 加载')
    for (const { asset, marker } of own.violations) console.error(`  - ${asset} 含 "${marker}"`)
    process.exitCode = 1
  }
  if (process.exitCode !== 1) console.log('滑块动画页包检查通过')
}
