import { readFileSync } from 'node:fs'
import { memes } from '@web/features/memes/config.ts'
import { m } from '@web/paraglide/messages.js'
import { describe, expect, it } from 'vitest'
import { memeDisplayName } from './client.ts'

const messages = (lang: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../messages/${lang}/ai-media-tasks.json`, import.meta.url), 'utf8'),
  ) as Record<string, string>

// 新加的梗要在「我的视频」里有各语言的名称：只靠英文配置名兜底时，中文界面会露出英文
describe('我的视频里的梗名称', () => {
  it('每个梗都有中英文名称文案，并按文案显示', () => {
    const en = messages('en')
    const zh = messages('zh')
    for (const meme of memes) {
      const key = `media_meme_${meme.id}`
      expect(
        en[key],
        `${key} 缺英文：在 plugins/media/messages/en/ai-media-tasks.json 补上`,
      ).toBeTruthy()
      expect(
        zh[key],
        `${key} 缺中文：在 plugins/media/messages/zh/ai-media-tasks.json 补上`,
      ).toBeTruthy()
      expect(memeDisplayName(meme.id)).toBe(en[key])
    }
  })

  it('不在配置里的梗显示通用名称', () => {
    expect(memeDisplayName('constructor')).toBe(m.media_video())
  })
})
