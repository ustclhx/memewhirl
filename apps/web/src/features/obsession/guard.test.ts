import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { faqData } from '../seo/structured-data.ts'
import { STAGE } from './art-data.ts'
import { obsessionFaq } from './faq.ts'
import { obsessionHead } from './head.ts'
import { characterNames, iconNames, sceneLabels } from './labels.ts'
import { OBSESSION_BREADCRUMB } from './seo.ts'
import { LEVELS } from './timeline.ts'

// 守卫（openspec add-obsession-animation design D4/D6）：
// 1. 文案、搜索信息与画面文字不出现他人品牌、作品与角色名（防侵权与误导）；
// 2. 滑块器只在浏览器本地画图与编码：不发网络请求、不收文件或摄像头输入。

const here = fileURLToPath(new URL('.', import.meta.url))
const app = join(here, '../../..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

const BRANDS = [
  'google',
  'gemini',
  'genshin',
  'honkai',
  'star rail',
  'ddlc',
  'doki',
  'monika',
  'yuri',
  'labubu',
  'monster energy',
]

/** 归一化：全角等兼容字符折成基本字符、去掉附加符号、小写 */
function normalize(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFKC').toLowerCase()
}

/** 各字段里出现的品牌词，返回「字段: 词」 */
function brandHits(fields: Readonly<Record<string, string>>): string[] {
  return Object.entries(fields).flatMap(([field, value]) => {
    const text = normalize(value)
    return BRANDS.filter((word) => new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(text)).map(
      (word) => `${field}: ${word}`,
    )
  })
}

/** 访客实际看到或搜索引擎实际读到的文字：解析后的消息、渲染出的 head、结构化数据、画面文字与素材标题 */
function renderedFields(): Record<string, string> {
  const fields: Record<string, string> = {}
  const messages = JSON.parse(readFileSync(join(app, 'messages/en/obsession.json'), 'utf8'))
  for (const [key, value] of Object.entries(messages))
    if (typeof value === 'string') fields[`messages.${key}`] = value
  const head = obsessionHead('en', 'https://example.com')
  head.meta.forEach((meta, index) => {
    const value = 'title' in meta ? meta.title : meta.content
    fields[`head.meta[${index}]`] = String(value)
  })
  head.scripts.forEach((script, index) => {
    fields[`head.jsonld[${index}]`] = JSON.stringify(JSON.parse(script.children))
  })
  fields['body.jsonld.faq'] = JSON.stringify(faqData(obsessionFaq()))
  const labels = sceneLabels()
  for (const id of LEVELS) fields[`scene.level.${id}`] = labels.level(id)
  fields['scene.watermark'] = labels.watermark
  for (const [id, name] of Object.entries(characterNames)) fields[`character.${id}`] = name()
  for (const [id, name] of Object.entries(iconNames)) fields[`icon.${id}`] = name()
  for (const path of files(join(app, 'public/obsession')).filter((p) => p.endsWith('.svg')))
    fields[`svg.${path.split('/').pop()}`] =
      readFileSync(path, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
  return fields
}

describe('滑块动画页守卫', () => {
  it('文案、标题、描述、替代文本、结构化数据与画面文字不含他人品牌或角色名', () => {
    expect(brandHits(renderedFields()), '换成原创名称，或改写成不指向他人作品的说法').toEqual([])
  })

  it('品牌词检查先解析再归一化：全角、转义、大小写与附加符号都能拦住', () => {
    expect(brandHits({ a: 'Ｇｅｍｉｎｉ' })).toEqual(['a: gemini'])
    expect(brandHits(JSON.parse('{"b":"\\u0047emini"}'))).toEqual(['b: gemini'])
    expect(brandHits({ c: 'Gémini fan art' })).toEqual(['c: gemini'])
    expect(brandHits({ d: 'STAR RAIL' })).toEqual(['d: star rail'])
    expect(brandHits({ e: 'stardust railway' })).toEqual([])
  })

  it('结构化数据的面包屑末项与页面上可见的面包屑同一个词', () => {
    expect(OBSESSION_BREADCRUMB).toBe(m.obsession_breadcrumb())
  })

  it('不发网络请求、不读文件或摄像头', () => {
    const banned =
      /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|getUserMedia|FileReader|createServerFn)\b|type="file"|['"]capture['"]/
    const hits = files(here)
      .filter((path) => /\.(ts|tsx)$/.test(path) && !path.endsWith('.test.ts'))
      .filter((path) => banned.test(readFileSync(path, 'utf8')))
    expect(hits, '滑块器只在本地画图与编码；需要联网的功能不放在 features/obsession').toEqual([])
  })

  it('气泡底图只有气泡本身，不带设计稿里转曲的示例文字', () => {
    // 设计稿的气泡组里有转曲的 Pizza；留着会和访客输入叠在一起，清空时也删不掉
    expect(
      STAGE.bubble.map((node) => node.k),
      '气泡内容由 scene.ts 按当前输入绘制，art-data 的 bubble 只保留气泡外形',
    ).toEqual(['e', 'e', 'p'])
  })
})
