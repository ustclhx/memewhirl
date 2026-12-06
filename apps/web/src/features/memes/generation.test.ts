import { memeGenerationOpen } from '@memewhirl/config/meme-generation'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { buildWranglerVar } from '../../../scripts/wrangler-vars.ts'
import { assertMemeGenerationOpen } from './generation.server.ts'

describe('真实生成开关', () => {
  it('生产构建只认 open：漏设、拼错与其他任何值一律关闭', () => {
    expect(memeGenerationOpen('open', 'production')).toBe(true)
    for (const value of [undefined, '', 'closed', 'clsoed', 'OPEN', ' open', 'on', 'true'])
      expect(memeGenerationOpen(value, 'production'), String(value)).toBe(false)
  })

  it('预发、本地与未经构建的测试：未设置视为开放，设了同样只认 open', () => {
    for (const env of ['staging', 'development', 'unbuilt']) {
      expect(memeGenerationOpen(undefined, env), env).toBe(true)
      expect(memeGenerationOpen('', env), env).toBe(true)
      expect(memeGenerationOpen('open', env), env).toBe(true)
      expect(memeGenerationOpen('closed', env), env).toBe(false)
      expect(memeGenerationOpen('clsoed', env), env).toBe(false)
    }
  })

  it('构建时从 wrangler.jsonc 读取所选环境的开关（固定配置样本，不依赖仓库当前取值）', () => {
    const sample = (production: string | undefined, staging?: string) =>
      JSON.stringify({
        env: {
          production: { vars: production === undefined ? {} : { MEME_GENERATION: production } },
          staging: { vars: staging === undefined ? {} : { MEME_GENERATION: staging } },
        },
      })
    const open = (deployEnv: string | undefined, config: string) =>
      memeGenerationOpen(
        buildWranglerVar('MEME_GENERATION', deployEnv, config),
        deployEnv ?? 'development',
      )
    // 生产 closed：关闭；生产 open：开放
    expect(buildWranglerVar('MEME_GENERATION', 'production', sample('closed'))).toBe('closed')
    expect(open('production', sample('closed'))).toBe(false)
    expect(buildWranglerVar('MEME_GENERATION', 'production', sample('open'))).toBe('open')
    expect(open('production', sample('open'))).toBe(true)
    // 生产缺省或拼错：关闭
    expect(buildWranglerVar('MEME_GENERATION', 'production', sample(undefined))).toBe('')
    expect(open('production', sample(undefined))).toBe(false)
    expect(open('production', sample('clsoed'))).toBe(false)
    // 预发 open：开放，不受生产关闭影响；预发未设置也开放
    expect(open('staging', sample('closed', 'open'))).toBe(true)
    expect(open('staging', sample('closed'))).toBe(true)
    // 本地开发（未选环境）：开放
    expect(open(undefined, sample('closed'))).toBe(true)
  })

  it('仓库配置：预发显式 open，生产取值为 open 或 closed', () => {
    expect(buildWranglerVar('MEME_GENERATION', 'staging')).toBe('open')
    expect(['open', 'closed']).toContain(buildWranglerVar('MEME_GENERATION', 'production'))
  })

  it('未经构建（测试、本地）时开放；构建写死 closed 或生产漏设时服务器拒收并返回 503', () => {
    expect(memeGenerationOpen()).toBe(true)
    expect(() => assertMemeGenerationOpen()).not.toThrow()
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    vi.stubGlobal('__MEME_GENERATION__', 'closed')
    expect(() => assertMemeGenerationOpen()).toThrow(
      expect.objectContaining({ code: 'GENERATION_CLOSED', status: 503 }),
    )
    vi.unstubAllGlobals()
    vi.stubGlobal('__DEPLOY_ENV__', 'production')
    expect(memeGenerationOpen()).toBe(false)
    expect(() => assertMemeGenerationOpen()).toThrow(
      expect.objectContaining({ code: 'GENERATION_CLOSED' }),
    )
  })
})
