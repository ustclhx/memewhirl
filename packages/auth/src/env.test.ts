import { defineTemplateConfig, EnvValidationError } from '@memewhirl/config'
import { describe, expect, it } from 'vitest'
import { parseAuthEnv } from './env.ts'

const config = defineTemplateConfig({
  app: { name: 'Test', url: 'https://example.test', supportEmail: 'support@example.test' },
  auth: { oauth: ['google'], turnstile: false },
})
const base = { BETTER_AUTH_SECRET: 'x'.repeat(32), APP_URL: 'https://example.test' }

function missingKeys(env: Record<string, string>, deployEnv: string) {
  try {
    parseAuthEnv(env, config, deployEnv)
    return []
  } catch (error) {
    if (!(error instanceof EnvValidationError)) throw error
    return error.missing
  }
}

describe('还没建好凭据的 OAuth 提供方', () => {
  it('预发构建标记 google 待建时，缺谷歌凭据也能通过，且标记随结果带出供二次解析', () => {
    expect(missingKeys({ ...base, AUTH_OAUTH_PENDING: 'google' }, 'staging')).toEqual([])
    const vars = parseAuthEnv({ ...base, AUTH_OAUTH_PENDING: 'google' }, config, 'staging')
    expect(vars.AUTH_OAUTH_PENDING).toBe('google')
    // createAuth 用同一份结果再解析一次，仍然通过
    expect(() => parseAuthEnv(vars, config, 'staging')).not.toThrow()
  })

  it('没有标记时缺谷歌凭据仍报缺项', () => {
    expect(missingKeys(base, 'staging')).toEqual(
      expect.arrayContaining(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']),
    )
  })

  it('生产构建下无论怎么配都不生效（监控环境标签写成 staging 也不行）', () => {
    for (const extra of [
      { AUTH_OAUTH_PENDING: 'google' },
      { AUTH_OAUTH_PENDING: 'google', SENTRY_ENVIRONMENT: 'staging' },
      { AUTH_OAUTH_PENDING: ' google , github ', SENTRY_ENVIRONMENT: 'development' },
    ]) {
      expect(missingKeys({ ...base, ...extra }, 'production')).toEqual(
        expect.arrayContaining(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']),
      )
    }
  })
})
