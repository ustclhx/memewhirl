import { readFileSync } from 'node:fs'
import { defineTemplateConfig } from '@memewhirl/config'
import { nodeSecretNames } from '@memewhirl/config/node'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import plugin from '../../plugin.ts'

const mocks = vi.hoisted(() => ({ handler: vi.fn(), workflow: vi.fn(() => ({})) }))
vi.mock('./media.ts', () => ({ createNodeMediaHandler: mocks.handler }))
vi.mock('./media-http.ts', () => ({ createNodeMediaWorkflowHttpHandler: vi.fn() }))
vi.mock('../jobs/hold-sweep.ts', () => ({ holdSweepers: [] }))
vi.mock('../jobs/orphan-reclaim.ts', () => ({ mediaOrphanReclaim: {} }))
vi.mock('@memewhirl/platform/node', () => ({
  createNodeQueueProducer: () => ({ producer: {} }),
  createNodeWorkflow: mocks.workflow,
}))

const repo = new URL('../../../../', import.meta.url)

describe('媒体服务商密钥', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Node 任务端从环境读取 yir 两个密钥并交给服务商', async () => {
    const { default: jobs } = await import('./jobs.ts')
    const yir = { YIR_API_KEY: 'fixture-key', YIR_WEBHOOK_SECRET: 'fixture-secret' }
    jobs.registerWorkflows({
      engine: { database: {} },
      config: { APP_URL: 'https://example.test', MEDIA_WEBHOOK_SECRET: 'fixture', ...yir },
      template: defineTemplateConfig({
        app: { name: 'fixture', url: 'https://example.test', supportEmail: 'a@example.test' },
        plugins: { media: { providers: ['yir'] } },
      }),
      observer: {},
      storage: {},
    } as unknown as Parameters<typeof jobs.registerWorkflows>[0])
    expect(mocks.handler.mock.calls[0]?.[1].providerEnv).toMatchObject(yir)
    for (const name of Object.keys(yir)) expect(nodeSecretNames).toContain(name)
  })

  it('每个服务商密钥在 Worker 与 Node 的 web、Node 任务端都有传递', () => {
    const paths = [
      'apps/web/src/server.ts',
      'apps/web/src/node/runtime.ts',
      'plugins/media/src/node/jobs.ts',
    ]
    const missing = paths.flatMap((path) => {
      const source = readFileSync(new URL(path, repo), 'utf8')
      return (plugin.secrets ?? [])
        .filter((name) => !new RegExp(`\\{ ${name}: (?:env|config)\\.${name} \\}`).test(source))
        .filter((name) => !(name === 'MEDIA_WEBHOOK_SECRET' && path.includes('plugins/')))
        .map((name) => `${path}: ${name}`)
    })
    expect(missing, '密钥须在这些文件里从环境传给媒体服务商，否则该运行目标按未配置处理').toEqual(
      [],
    )
  })
})
