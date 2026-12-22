// 滑块动画页包检查（openspec add-obsession-animation tasks 5.2）：
// 1. 首页与各梗落地页的启动脚本（HTML 列出的脚本、水合入口立即 import() 的分包及它们的静态闭包，
//    与 check-home-bundle 的水合闭包同一口径）里不得有滑块器、画面素材、导出、GIF Worker 与 gifenc。
//    按 sourcemap 识别实际模块来源，另查代码特征（Worker 资源名、导出参数）；只许入口链接与 head 需要的纯数据模块。
// 2. 四个梗页的首屏脚本 gzip 比改动前基准多出不超过 1 KiB。
// 3. 本页启动脚本不含导出与 GIF 编码代码：它们只在点击保存时 import()。
// 用法：node scripts/check-obsession-bundle.mjs [dist/client]；`pnpm build` 在首页包检查后自动执行。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { isMain } from '../../../scripts/lib/is-main.mjs'
import {
  entryDynamicImports,
  entryScripts,
  htmlScripts,
  staticClosure,
} from './check-home-bundle.mjs'

/** 旧页启动脚本可以出现的本功能模块：入口链接、路由 head 与它用到的纯数据 */
export const ALLOWED_SOURCES = [
  /(?:^|\/)src\/routes\/obsession-animation\.tsx$/,
  /(?:^|\/)src\/features\/obsession\/(?:seo|head)\.ts$/,
  /(?:^|\/)src\/features\/obsession\/ui\/home-link\.tsx$/,
]
/** 本功能的其他模块与编码库都不许进旧页启动脚本 */
const FEATURE_SOURCE =
  /(?:^|\/)src\/features\/obsession\/|(?:^|\/)node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?gifenc\//
/** 导出模块与编码库：本页启动脚本里也不许有 */
const EXPORT_SOURCE =
  /(?:^|\/)src\/features\/obsession\/(?:export-video|export-gif|gif\.worker)\.ts$|(?:^|\/)gifenc\//

/** 代码特征（sourcemap 缺失时的兜底）：输入框 id、关键帧字段、Worker 资源名、视频码率参数、gifenc 循环扩展块 */
export const STUDIO_MARKERS = ['obsession-letter', 'irisFill', 'gif.worker']
export const EXPORT_MARKERS = ['videoBitsPerSecond', 'NETSCAPE2.0', 'gif.worker']

/**
 * 四个梗页改动前（main e100493b0）的首屏脚本 gzip。本功能只许它们各多 1 KiB（路由登记、导航文字与描述）；
 * 以后梗页自身有改动、体积合理变化时，在同一 PR 里更新这里的基准并说明原因。
 */
export const LANDING_BASELINE = {
  'ai-dance-generator.html': 325504,
  'ai-hug-generator.html': 325504,
  'ai-sway-dance.html': 325504,
  'head-bop-animation.html': 325504,
}
export const LANDING_GROWTH_LIMIT = 1024

export const OBSESSION_PAGE = 'obsession-animation.html'

function mapSources(clientDir, asset) {
  const file = join(clientDir, `${asset}.map`)
  if (!existsSync(file)) return []
  try {
    const { sources } = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(sources) ? sources : []
  } catch {
    return []
  }
}

/** 页面启动脚本：HTML 列出的脚本与水合入口立即 import() 的分包，及它们的静态闭包 */
export function bootScripts(clientDir, page) {
  const html = readFileSync(join(clientDir, page), 'utf8')
  const scripts = htmlScripts(html)
  const boot = entryDynamicImports(clientDir, entryScripts(html))
  return staticClosure(clientDir, [...scripts, ...boot])
}

/** 首屏脚本 gzip（HTML 列出的脚本及静态闭包，与首页包检查的预算口径一致） */
export function initialGzip(clientDir, page) {
  const html = readFileSync(join(clientDir, page), 'utf8')
  const files = staticClosure(clientDir, htmlScripts(html))
  let bytes = 0
  for (const asset of files)
    bytes += gzipSync(readFileSync(join(clientDir, asset)), { level: 9 }).length
  return { files, bytes }
}

/** 启动脚本中不该出现的模块来源与代码特征 */
export function violations(clientDir, files, { sources, markers }) {
  const found = []
  for (const asset of files) {
    for (const source of mapSources(clientDir, asset))
      if (sources(source)) found.push({ asset, what: source.replace(/^(?:\.\.\/)+/, '') })
    const code = readFileSync(join(clientDir, asset), 'utf8')
    for (const marker of markers)
      if (code.includes(marker)) found.push({ asset, what: `"${marker}"` })
  }
  return found
}

const forbiddenOnOldPages = (source) =>
  FEATURE_SOURCE.test(source) && !ALLOWED_SOURCES.some((pattern) => pattern.test(source))

export function checkObsessionBundle(clientDir, baselines = LANDING_BASELINE) {
  const errors = []
  const report = []
  if (!existsSync(join(clientDir, OBSESSION_PAGE))) {
    errors.push(`找不到预渲染页 ${OBSESSION_PAGE}`)
    return { errors, report }
  }
  for (const page of ['index.html', ...Object.keys(baselines)]) {
    if (!existsSync(join(clientDir, page))) {
      errors.push(`找不到预渲染页 ${page}（改了梗页地址时同步本文件）`)
      continue
    }
    const { files, bytes } = initialGzip(clientDir, page)
    const baseline = baselines[page]
    report.push(
      `  ${page}：首屏 ${files.length} 个脚本，gzip ${bytes} B` +
        (baseline === undefined ? '' : `（基准 ${baseline} B，增加 ${bytes - baseline} B）`),
    )
    if (baseline !== undefined && bytes - baseline > LANDING_GROWTH_LIMIT)
      errors.push(
        `${page} 首屏脚本 gzip 比基准多 ${bytes - baseline} B，超过 ${LANDING_GROWTH_LIMIT} B：` +
          '把新增内容移出路由 head、页头页脚与共享模块，或在合理变化时更新 LANDING_BASELINE 并在 PR 说明',
      )
    for (const { asset, what } of violations(clientDir, bootScripts(clientDir, page), {
      sources: forbiddenOnOldPages,
      markers: STUDIO_MARKERS,
    }))
      errors.push(
        `${page} 的启动脚本 ${asset} 含 ${what}：入口链接用 ui/home-link.tsx，路由 head 只用 seo.ts / head.ts，` +
          '不要从旧页或启动时静态导入、立即 import() 滑块器、导出模块或 GIF Worker',
      )
  }
  const own = initialGzip(clientDir, OBSESSION_PAGE)
  report.push(`  ${OBSESSION_PAGE}：首屏 ${own.files.length} 个脚本，gzip ${own.bytes} B`)
  for (const { asset, what } of violations(clientDir, bootScripts(clientDir, OBSESSION_PAGE), {
    sources: (source) => EXPORT_SOURCE.test(source),
    markers: EXPORT_MARKERS,
  }))
    errors.push(
      `${OBSESSION_PAGE} 的启动脚本 ${asset} 含 ${what}：导出与 GIF 编码代码应在点击保存时用 import() 加载`,
    )
  return { errors, report }
}

if (isMain(import.meta.url)) {
  const clientDir = resolve(process.argv[2] ?? join(dirname(process.argv[1]), '../dist/client'))
  const { errors, report } = checkObsessionBundle(clientDir)
  for (const line of report) console.log(line)
  if (errors.length > 0) {
    console.error('滑块动画页包检查失败：')
    for (const error of errors) console.error(`  - ${error}`)
    process.exitCode = 1
  } else console.log('滑块动画页包检查通过')
}
