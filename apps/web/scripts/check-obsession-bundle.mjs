// 滑块动画页包检查（openspec add-obsession-animation tasks 5.2）：
// 1. 首页与各梗落地页的启动脚本里不得有滑块器、画面素材、导出、GIF Worker 与 gifenc。启动脚本从 HTML 列出的脚本
//    与水合入口的 import() 出发，递归追踪静态导入、模块顶层立即执行的 import()（含 Vite 预加载及其依赖、
//    定义后立即调用的函数里的）和启动脚本里创建的 Worker；放在函数里（点击、路由懒加载）才执行的 import() 不算。
//    按 sourcemap 识别实际模块来源，另查代码特征（Worker 资源名、导出参数）；只许入口链接与 head 需要的纯数据模块。
// 2. 各梗页（LANDING_BASELINE）的首屏脚本 gzip 比基准多出不超过 1 KiB。
// 3. 本页启动脚本不含导出与 GIF 编码代码：它们只在点击保存时 import()。
// 用法：node scripts/check-obsession-bundle.mjs [dist/client]；`pnpm build` 在首页包检查后自动执行。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { isMain } from '../../../scripts/lib/is-main.mjs'
import {
  entryDynamicImports,
  entryScripts,
  htmlScripts,
  STATIC_IMPORT,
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
 * 各梗页的首屏脚本 gzip，check-kling-cost-bundle.mjs 也用这一份。原值 328264（同步模板 0.26.0 后）；
 * 加入 Fashion Show 前 main 实测 328914，梗配置、页头导航和说明的加载入口多 899 B；它的说明与问答单独拆包（features/memes/content.ts），不进其他梗页。
 * 口径：全新检出，pnpm install --frozen-lockfile 后用 Node 22（与 CI 相同）pnpm build，取本脚本打印的数；
 * gzip 由 Node 自带的 zlib 计算，换大版本会差一百多字节。
 * 之后的新功能只许它们各多 1 KiB（路由登记、导航文字与描述）；
 * 以后梗页自身有改动、体积合理变化时，在同一 PR 里更新这里的基准并说明原因。
 */
export const LANDING_BASELINE = {
  'ai-dance-generator.html': 329813,
  'ai-hug-generator.html': 329813,
  'ai-sway-dance.html': 329813,
  'head-bop-animation.html': 329813,
  'fashion-show-ai.html': 329813,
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

// 压缩后代码的轻量词法扫描：跳过字符串、模板、注释与正则字面量，记下括号、逗号、分号、箭头与 import 的位置
const CLOSE = { '(': ')', '[': ']', '{': '}' }
const WORD = /[\w$]/
const REGEX_AFTER = '(,=:[!&|?{};+-*%<>~^'
const REGEX_AFTER_WORD = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'instanceof',
  'yield',
  'await',
])
const CONTROL_WORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'with'])

function skipQuoted(code, i, quote) {
  let j = i + 1
  while (j < code.length && code[j] !== quote) j += code[j] === '\\' ? 2 : 1
  return j + 1
}

function skipRegex(code, i) {
  let j = i + 1
  let inClass = false
  while (j < code.length) {
    const c = code[j]
    if (c === '\\') j += 2
    else {
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) break
      else if (c === '\n') return i + 1
      j++
    }
  }
  j++
  while (j < code.length && WORD.test(code[j])) j++
  return j
}

/** 词法记号：{ i, t, match? }，括号互记配对记号的下标 */
export function tokenize(code) {
  const tokens = []
  const stack = []
  let prev = ''
  let prevWord = ''
  let i = 0
  // 模板字面量：从 i 读到结尾反引号或 `${`
  const template = (start) => {
    let j = start
    while (j < code.length) {
      if (code[j] === '\\') j += 2
      else if (code[j] === '`') return { end: j + 1, open: false }
      else if (code[j] === '$' && code[j + 1] === '{') return { end: j + 2, open: true, at: j + 1 }
      else j++
    }
    return { end: j, open: false }
  }
  const enterTemplate = (start) => {
    const part = template(start)
    if (part.open) {
      tokens.push({ i: part.at, t: '{' })
      stack.push({ token: tokens.length - 1, template: true })
      prev = '{'
    } else prev = '"'
    prevWord = ''
    return part.end
  }
  while (i < code.length) {
    const c = code[i]
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r') {
      i++
      continue
    }
    if (c === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i)
      i = end < 0 ? code.length : end
      continue
    }
    if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2)
      i = end < 0 ? code.length : end + 2
      continue
    }
    if (c === '"' || c === "'") {
      i = skipQuoted(code, i, c)
      prev = '"'
      prevWord = ''
      continue
    }
    if (c === '`') {
      i = enterTemplate(i + 1)
      continue
    }
    if (
      c === '/' &&
      (prev === '' || REGEX_AFTER.includes(prev) || REGEX_AFTER_WORD.has(prevWord))
    ) {
      i = skipRegex(code, i)
      prev = '"'
      prevWord = ''
      continue
    }
    if (WORD.test(c)) {
      let j = i
      while (j < code.length && WORD.test(code[j])) j++
      const word = code.slice(i, j)
      if (word === 'import') tokens.push({ i, t: 'import' })
      prev = 'a'
      prevWord = word
      i = j
      continue
    }
    prevWord = ''
    if (c === '=' && code[i + 1] === '>') {
      tokens.push({ i, t: '=>' })
      prev = '>'
      i += 2
      continue
    }
    if (c in CLOSE) {
      tokens.push({ i, t: c })
      stack.push({ token: tokens.length - 1, template: false })
    } else if (c === ')' || c === ']' || c === '}') {
      const open = stack.pop()
      tokens.push({ i, t: c })
      if (open) {
        tokens[open.token].match = tokens.length - 1
        tokens[tokens.length - 1].match = open.token
        // 模板里的 `${…}` 结束：回到模板文字
        if (open.template) {
          i = enterTemplate(i + 1)
          continue
        }
      }
    } else if (c === ',' || c === ';') tokens.push({ i, t: c })
    prev = c
    i++
  }
  return tokens
}

/** 箭头函数表达式体的结束记号：同层的逗号、分号或外层的右括号 */
function expressionEnd(tokens, from) {
  let k = from
  while (k < tokens.length) {
    const { t, match } = tokens[k]
    if (t === ',' || t === ';' || t === ')' || t === ']' || t === '}') return k
    k = (t === '(' || t === '[' || t === '{') && match !== undefined ? match + 1 : k + 1
  }
  return k
}

const MAP_DEPS = /^\s*__vite__mapDeps\(\s*\[([\d,\s]*)\]\s*\)/
const DEPS_TABLE = /m\.f\|\|\(m\.f=(\[[^\]]*\])/
const IMPORT_CALL = /^import\(\s*["'`]([^"'`$]+\.js)["'`]\s*\)/
const WORKER =
  /\bnew\s+(?:Shared)?Worker\(\s*(?:(["'`])\1\s*\+\s*)?new\s+URL\(\s*["'`]([^"'`$]+?\.js)["'`]/g
/** 地址直接写成字面量的 Worker：`new Worker("/assets/x.js")` */
const LITERAL_WORKER = /\bnew\s+(?:Shared)?Worker\(\s*(["'`])([^"'`$]+?\.js)\1\s*[,)]/g

const resolveAsset = (asset, specifier) =>
  specifier.startsWith('/') ? specifier : posix.join(posix.dirname(asset), specifier)

/** `from` 处的记号是否紧接着开始一次调用：`(` 前只有空白 */
function calledAt(code, tokens, from) {
  const next = tokens[from + 1]
  return next?.t === '(' && code.slice(tokens[from].i + 1, next.i).trim() === ''
}

/** 箭头函数是否写成 `(async () => …)()`：包住它的括号紧接着被调用；`end` 是函数体后的记号下标 */
function invokedArrow(code, tokens, arrow, end) {
  const close = tokens[end]
  if (close?.t !== ')' || close.match === undefined || !calledAt(code, tokens, end)) return false
  const head = code.slice(tokens[close.match].i + 1, tokens[arrow].i).trim()
  return /^(?:async\b\s*)?(?:\([\s\S]*\)|[\w$]+)$/.test(head)
}

/** 函数表达式是否定义后立即调用（生成器不算：调用只创建迭代器）：`(function(){…})()`、`(function(){…}())`、`!function(){…}()`、`x=function(){…}()` */
function invokedFunction(code, tokens, params, bodyEnd) {
  const head = code.slice(0, tokens[params].i)
  if (!/(?:[(!+~\-=,:?&|[]|\bvoid\b)\s*(?:async\s+)?function\b\s*[\w$]*\s*$/.test(head))
    return false
  if (calledAt(code, tokens, bodyEnd)) return true
  return tokens[bodyEnd + 1]?.t === ')' && calledAt(code, tokens, bodyEnd + 1)
}

/**
 * 模块加载时就会执行的 import() 目标（以 `/assets/...` 表示）：不在任何函数体里的 import()，
 * 以及 Vite 预加载 `helper(() => import(x), __vite__mapDeps([...]))` 立即调用时的 x 与预加载依赖。
 */
export function immediateImports(asset, code) {
  const tokens = tokenize(code)
  const deferred = []
  const preloads = []
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k]
    if (token.t === '=>') {
      const body = tokens[k + 1]
      if (
        body?.t === '{' &&
        body.match !== undefined &&
        code.slice(token.i + 2, body.i).trim() === ''
      ) {
        if (!invokedArrow(code, tokens, k, body.match + 1))
          deferred.push([body.i, tokens[body.match].i])
        continue
      }
      const end = expressionEnd(tokens, k + 1)
      const endIndex = tokens[end]?.i ?? code.length
      // Vite 预加载：`helper(()=>import(x)…, __vite__mapDeps([…]))` 中的箭头由 helper 立即调用
      const deps =
        tokens[k - 1]?.t === ')' &&
        tokens[k - 2]?.t === '(' &&
        tokens[k - 3]?.t === '(' &&
        tokens[k + 1]?.t === 'import' &&
        tokens[end]?.t === ','
          ? code.slice(endIndex + 1).match(MAP_DEPS)
          : null
      if (deps) preloads.push({ at: tokens[k - 3].i, deps: deps[1] })
      else if (!invokedArrow(code, tokens, k, end)) deferred.push([token.i, endIndex])
      continue
    }
    // 函数、方法的 `(…){` 体（if/for/while/switch/catch/with 的块除外）
    if (token.t === '{' && tokens[k - 1]?.t === ')' && token.match !== undefined) {
      const close = tokens[k - 1]
      if (code.slice(close.i + 1, token.i).trim() !== '' || close.match === undefined) continue
      const word = code.slice(0, tokens[close.match].i).match(/([\w$]+)\s*$/)?.[1]
      if (word && CONTROL_WORDS.has(word)) continue
      if (!invokedFunction(code, tokens, close.match, token.match))
        deferred.push([token.i, tokens[token.match].i])
    }
  }
  const immediate = (index) => !deferred.some(([start, end]) => index > start && index < end)
  const targets = new Set()
  for (const token of tokens) {
    if (token.t !== 'import' || !immediate(token.i)) continue
    const specifier = code.slice(token.i).match(IMPORT_CALL)?.[1]
    if (specifier) targets.add(resolveAsset(asset, specifier))
  }
  const table = code.match(DEPS_TABLE)?.[1]
  const paths = table ? JSON.parse(table) : []
  for (const { at, deps } of preloads) {
    if (!immediate(at)) continue
    for (const index of deps.split(',').filter(Boolean)) {
      const path = paths[Number(index)]
      if (typeof path === 'string' && path.endsWith('.js'))
        targets.add(`/${path.replace(/^\//, '')}`)
    }
  }
  return [...targets]
}

/** 代码里创建的 Worker 的脚本（不论在哪里创建：旧页启动脚本本就不该引用滑块器的 Worker） */
export function workerTargets(asset, code) {
  return [
    ...[...code.matchAll(WORKER)].map((match) => resolveAsset(asset, match[2])),
    // 字面量地址相对页面解析（预渲染页都在根目录），不相对脚本所在目录
    ...[...code.matchAll(LITERAL_WORKER)].map((match) => posix.join('/', match[2])),
  ]
}

/**
 * 页面启动脚本：HTML 列出的脚本与水合入口的 import() 出发，递归追踪静态导入、
 * 顶层立即执行的 import()（含 Vite 预加载依赖）与 Worker 脚本
 */
export function bootScripts(clientDir, page) {
  const html = readFileSync(join(clientDir, page), 'utf8')
  const queue = [...htmlScripts(html), ...entryDynamicImports(clientDir, entryScripts(html))]
  const seen = new Set()
  while (queue.length > 0) {
    const asset = queue.shift()
    if (seen.has(asset)) continue
    const file = join(clientDir, asset)
    if (!existsSync(file)) continue
    seen.add(asset)
    const code = readFileSync(file, 'utf8')
    for (const [, specifier] of code.matchAll(STATIC_IMPORT))
      if (!/^[a-z]+:/i.test(specifier)) queue.push(resolveAsset(asset, specifier))
    queue.push(...immediateImports(asset, code), ...workerTargets(asset, code))
  }
  return [...seen]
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
