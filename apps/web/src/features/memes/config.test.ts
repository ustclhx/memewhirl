import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { log } from '@memewhirl/shared/log'
import { describe, expect, it, vi } from 'vitest'
import { findMeme, hasLanding, landingMemes, memePage, memes, memeTitle } from './config.ts'
import { readMemePrompt } from './prompt.server.ts'
import { memeServerConfig } from './server-config.server.ts'

// 名字含声音的固定参数只能是 false（design D1）
const AUDIO_PARAM = /^(generate_audio|audio|with_audio|enable_audio|sound)$/
function audioEnabled(params: Record<string, unknown>) {
  return Object.entries(params).some(([key, value]) => AUDIO_PARAM.test(key) && value !== false)
}

const publicDir = fileURLToPath(new URL('../../../public', import.meta.url))

describe('梗配置', () => {
  it('公开与服务器两份 id 一一对应，id 与 slug 唯一且格式正确', () => {
    const ids = memes.map((meme) => meme.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(landingMemes.map((meme) => meme.slug)).size).toBe(landingMemes.length)
    expect(Object.keys(memeServerConfig).sort()).toEqual([...ids].sort())
    for (const meme of memes) expect(meme.id).toMatch(/^[a-z0-9-]+$/)
    for (const meme of landingMemes) expect(meme.slug).toMatch(/^[a-z0-9-]+$/)
  })

  it('产品决策（事项 282）：Headbop 有独立落地页 head-bop-animation，不再是跳舞页里的预置动作', () => {
    expect(findMeme('headbop')).toMatchObject({ slug: 'head-bop-animation' })
    expect(landingMemes.map((meme) => meme.id)).toContain('headbop')
    // 落地页标题为搜索词写得长，生成页用短标题；其他梗生成页标题沿用落地页标题
    const headbop = findMeme('headbop')
    if (headbop) expect(memeTitle(headbop)).toBe('AI Headbop Generator')
    for (const meme of landingMemes.filter((item) => !item.createTitle))
      expect(memeTitle(meme)).toBe(meme.landing.title)
  })

  it('预置动作的宿主是有落地页的梗，锚点就是梗 id，不与宿主页已有的区块 id 冲突', () => {
    const hosted = memes.filter((meme) => !hasLanding(meme))
    for (const meme of hosted) {
      const host = landingMemes.find((item) => item.id === meme.host)
      expect(host, `${meme.id} 的 host 必须是有落地页的梗`).toBeDefined()
      expect(memePage(meme)).toEqual({ slug: host?.slug, hash: meme.id })
      expect([
        'faq-title',
        'more-title',
        'how-to',
        'how-to-title',
        'about',
        'about-title',
        'photo-tips',
        'photo-tips-title',
        'fixes',
        'fixes-title',
        'ideas',
        'ideas-title',
      ]).not.toContain(meme.id)
    }
    for (const meme of landingMemes) expect(memePage(meme)).toEqual({ slug: meme.slug })
  })

  it('示例、卡片与分享图文件都存在，分享图标题每行不超过 9 个字母', () => {
    for (const meme of memes)
      for (const path of [meme.example.video, meme.example.poster, meme.card.image])
        expect(existsSync(`${publicDir}${path}`), path).toBe(true)
    for (const meme of landingMemes) {
      expect(existsSync(`${publicDir}${meme.og.image}`), meme.og.image).toBe(true)
      for (const line of meme.og.title)
        expect(line.replace(/\s/g, '').length).toBeLessThanOrEqual(9)
    }
  })

  it('服务器配置：模型键非空，固定参数不得开启声音（版权音乐底线）', () => {
    for (const [id, server] of Object.entries(memeServerConfig)) {
      expect(server.modelKey.trim(), id).not.toBe('')
      for (const [key, value] of Object.entries(server.fixedParams)) {
        if (AUDIO_PARAM.test(key)) expect(value, `${id}.${key}`).toBe(false)
      }
    }
  })

  it('声音检查能拦住开启声音的写法', () => {
    expect(audioEnabled({ generate_audio: true })).toBe(true)
    expect(audioEnabled({ enable_audio: 'true' })).toBe(true)
    expect(audioEnabled({ generate_audio: false, duration: 6 })).toBe(false)
  })

  it('公开与服务器配置不含提示词，每个梗按 id 从密钥取值', () => {
    const fixtures: Record<string, string> = {
      dance: 'fixture dance',
      hug: 'fixture hug',
      sway: 'fixture sway',
      headbop: 'fixture headbop',
      'fashion-show': 'fixture fashion show',
    }
    const secret = JSON.stringify(fixtures)
    for (const meme of memes) {
      const config = memeServerConfig[meme.id]
      expect(Object.keys(config ?? {}).sort()).toEqual(['fixedParams', 'modelKey'])
      expect(config?.fixedParams).not.toHaveProperty('prompt')
      expect(meme).not.toHaveProperty('prompt')
      expect(readMemePrompt(meme.id, secret)).toBe(fixtures[meme.id])
    }
  })

  it.each([
    [undefined, 'missing_secret'],
    ['broken fixture', 'invalid_json'],
    ['null', 'expected_object'],
    ['[]', 'expected_object'],
    ['"fixture"', 'expected_object'],
    ['{"hug":"fixture"}', 'missing_meme'],
    ['{"dance":42}', 'invalid_prompt'],
    ['{"dance":"  "}', 'invalid_prompt'],
  ] as const)('配置无效时返回 503，日志只包含梗 id 和原因（%#）', (secret, reason) => {
    const logger = vi.spyOn(log, 'error').mockImplementation(() => {})
    try {
      expect(() => readMemePrompt('dance', secret)).toThrowError(
        expect.objectContaining({ code: 'MEME_UNAVAILABLE', status: 503 }),
      )
      expect(logger.mock.calls).toEqual([['meme.prompt_unavailable', { memeId: 'dance', reason }]])
    } finally {
      logger.mockRestore()
    }
  })
})
