import { readFileSync } from 'node:fs'
import { memes } from '@web/features/memes/config.ts'
import { describe, expect, it, vi } from 'vitest'
import { memeDisplayName } from './client.ts'

// 测试译名与配置名不同（配置 Sway、英文词条也是 Sway），写死个别梗或退回配置名都会被断言发现
vi.mock('@web/paraglide/messages.js', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) =>
        typeof key === 'string' && (key.startsWith('media_meme_') || key === 'media_video')
          ? () => `译名:${key}`
          : undefined,
    },
  ),
}))

const messages = (lang: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../messages/${lang}/ai-media-tasks.json`, import.meta.url), 'utf8'),
  ) as Record<string, string>

describe('我的视频里的梗名称', () => {
  it('每个梗都有中英文名称文案', () => {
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
    }
  })

  it('每个梗都按 media_meme_<梗 id> 文案显示，不退回配置名', () => {
    for (const meme of memes)
      expect(memeDisplayName(meme.id), meme.id).toBe(`译名:media_meme_${meme.id}`)
  })

  it('不在配置里的梗显示通用名称', () => {
    expect(memeDisplayName('constructor')).toBe('译名:media_video')
  })
})
