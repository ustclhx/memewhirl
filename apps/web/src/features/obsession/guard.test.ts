import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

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

describe('滑块动画页守卫', () => {
  it('文案、搜索信息、画面文字与素材不含他人品牌或角色名', () => {
    const sources = [
      join(app, 'messages/en/obsession.json'),
      ...files(here).filter((path) => /\.(ts|tsx)$/.test(path) && !path.endsWith('.test.ts')),
      ...files(join(app, 'public/obsession')).filter((path) => path.endsWith('.svg')),
    ]
    const hits = sources.flatMap((path) => {
      const text = readFileSync(path, 'utf8').normalize('NFKC').toLowerCase()
      return BRANDS.filter((word) => new RegExp(`\\b${word}\\b`).test(text)).map(
        (word) => `${path}: ${word}`,
      )
    })
    expect(hits, '换成原创名称，或改写成不指向他人作品的说法').toEqual([])
  })

  it('不发网络请求、不读文件或摄像头', () => {
    const banned =
      /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|getUserMedia|FileReader|createServerFn)\b|type="file"|['"]capture['"]/
    const hits = files(here)
      .filter((path) => /\.(ts|tsx)$/.test(path) && !path.endsWith('.test.ts'))
      .filter((path) => banned.test(readFileSync(path, 'utf8')))
    expect(hits, '滑块器只在本地画图与编码；需要联网的功能不放在 features/obsession').toEqual([])
  })
})
