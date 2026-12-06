import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { buildWranglerVar } from '../../../scripts/wrangler-vars.ts'
import { assertMemeGenerationOpen } from './generation.server.ts'
import { memeGenerationOpen } from './generation.ts'

describe('真实生成开关', () => {
  it('只有 closed 时关闭，其余取值与未设置一律开放', () => {
    for (const value of ['closed', ' closed ', 'CLOSED'])
      expect(memeGenerationOpen(value), value).toBe(false)
    for (const value of [undefined, '', 'open', 'off', 'close'])
      expect(memeGenerationOpen(value), String(value)).toBe(true)
  })

  it('构建时从 wrangler.jsonc 读取所选环境的开关（固定配置样本，不依赖仓库当前取值）', () => {
    const sample = (production: string | undefined) =>
      JSON.stringify({
        env: {
          production: { vars: production === undefined ? {} : { MEME_GENERATION: production } },
          // 预发不设：照常开放（模拟生成）
          staging: { vars: { SEARCH_INDEXING: 'off' } },
        },
      })
    const open = (deployEnv: string | undefined, config: string) =>
      memeGenerationOpen(buildWranglerVar('MEME_GENERATION', deployEnv, config))
    // 生产 closed：关闭
    expect(buildWranglerVar('MEME_GENERATION', 'production', sample('closed'))).toBe('closed')
    expect(open('production', sample('closed'))).toBe(false)
    // 生产 open：开放
    expect(buildWranglerVar('MEME_GENERATION', 'production', sample('open'))).toBe('open')
    expect(open('production', sample('open'))).toBe(true)
    // 缺省：空串，开放
    expect(buildWranglerVar('MEME_GENERATION', 'production', sample(undefined))).toBe('')
    expect(open('production', sample(undefined))).toBe(true)
    // 预发：生产关闭也不影响预发
    expect(buildWranglerVar('MEME_GENERATION', 'staging', sample('closed'))).toBe('')
    expect(open('staging', sample('closed'))).toBe(true)
    // 未选环境（本地开发、未带 CLOUDFLARE_ENV 的构建）：开放
    expect(open(undefined, sample('closed'))).toBe(true)
  })

  it('仓库配置：预发不设开关，生产取值能被读出', () => {
    expect(buildWranglerVar('MEME_GENERATION', 'staging')).toBe('')
    expect(['open', 'closed']).toContain(buildWranglerVar('MEME_GENERATION', 'production'))
  })

  it('未经构建（测试、本地）时开放；构建写死 closed 时服务器拒收并返回 503', () => {
    expect(memeGenerationOpen()).toBe(true)
    expect(() => assertMemeGenerationOpen()).not.toThrow()
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    expect(memeGenerationOpen()).toBe(false)
    expect(() => assertMemeGenerationOpen()).toThrow(
      expect.objectContaining({ code: 'GENERATION_CLOSED', status: 503 }),
    )
  })
})
