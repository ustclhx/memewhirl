// Kling 成本页包检查（openspec add-kling-cost-page tasks 5.2）：
// 1. 首页、各梗页与滑块动画页的启动脚本里不得有本页的费率、计算器与问答代码；启动脚本的追踪方法
//    与滑块页检查相同（check-obsession-bundle.mjs 的 bootScripts）。
// 2. 这些旧页的首屏脚本 gzip 比基准多出不超过 1 KiB。
// 用法：node scripts/check-kling-cost-bundle.mjs [dist/client]；`pnpm build` 在滑块页包检查后自动执行。
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isMain } from '../../../scripts/lib/is-main.mjs'
import {
  bootScripts,
  initialGzip,
  LANDING_BASELINE,
  LANDING_GROWTH_LIMIT,
  violations,
} from './check-obsession-bundle.mjs'

export const KLING_COST_PAGE = 'kling-4-5-cost.html'

/** 旧页启动脚本可以出现的本功能模块：入口链接、路由登记、head 与它用到的纯数据 */
const ALLOWED_SOURCES = [
  /(?:^|\/)src\/routes\/kling-4-5-cost\.tsx$/,
  /(?:^|\/)src\/features\/kling-cost\/(?:seo|head)\.ts$/,
  /(?:^|\/)src\/features\/kling-cost\/ui\/home-link\.tsx$/,
]
const FEATURE_SOURCE = /(?:^|\/)src\/features\/kling-cost\//

/** 代码特征（sourcemap 缺失时的兜底）：费率表的来源地址、计算器容器属性 */
export const KLING_COST_MARKERS = ['docs.venice.ai/models', 'data-kling-calculator']

/**
 * 旧页的首屏脚本 gzip；梗页与滑块页检查共用 LANDING_BASELINE，
 * 测量口径写在那里。首页与滑块页原值 210733、230738（加入成本页前）；加入 Fashion Show 前 main 实测 210933、231619，
 * 梗配置多一条，分别多 338 B、94 B。
 * 旧页自身有改动、体积合理变化时，在同一 PR 里更新并说明原因。
 */
export const OLD_PAGE_BASELINE = {
  'index.html': 211271,
  'obsession-animation.html': 231713,
  ...LANDING_BASELINE,
}

export function checkKlingCostBundle(clientDir, baselines = OLD_PAGE_BASELINE) {
  const errors = []
  const report = []
  for (const page of [...Object.keys(baselines), KLING_COST_PAGE])
    if (!existsSync(join(clientDir, page)))
      errors.push(`找不到预渲染页 ${page}（改了地址时同步本文件）`)
  if (errors.length > 0) return { errors, report }
  for (const [page, baseline] of Object.entries(baselines)) {
    const { files, bytes } = initialGzip(clientDir, page)
    const growth = bytes - baseline
    report.push(
      `  ${page}：首屏 ${files.length} 个脚本，gzip ${bytes} B（基准 ${baseline} B，增加 ${growth} B）`,
    )
    if (growth > LANDING_GROWTH_LIMIT)
      errors.push(
        `${page} 首屏脚本 gzip 比基准多 ${growth} B，超过 ${LANDING_GROWTH_LIMIT} B：` +
          '把新增内容移出路由 head、页脚与共享模块，或在合理变化时更新基准并在 PR 说明',
      )
    for (const { asset, what } of violations(clientDir, bootScripts(clientDir, page), {
      sources: (source) =>
        FEATURE_SOURCE.test(source) && !ALLOWED_SOURCES.some((pattern) => pattern.test(source)),
      markers: KLING_COST_MARKERS,
    }))
      errors.push(
        `${page} 的启动脚本 ${asset} 含 ${what}：入口链接用 ui/home-link.tsx，路由 head 只用 seo.ts / head.ts，` +
          '不要从旧页引用费率、计算器或问答',
      )
  }
  const own = initialGzip(clientDir, KLING_COST_PAGE)
  report.push(`  ${KLING_COST_PAGE}：首屏 ${own.files.length} 个脚本，gzip ${own.bytes} B`)
  return { errors, report }
}

if (isMain(import.meta.url)) {
  const clientDir = resolve(process.argv[2] ?? join(dirname(process.argv[1]), '../dist/client'))
  const { errors, report } = checkKlingCostBundle(clientDir)
  for (const line of report) console.log(line)
  if (errors.length > 0) {
    console.error('Kling 成本页包检查失败：')
    for (const error of errors) console.error(`  - ${error}`)
    process.exitCode = 1
  } else console.log('Kling 成本页包检查通过')
}
