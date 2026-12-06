import { registerAppNav, resetAppNav, resolveAppNav } from '@web/features/app-shell/nav.ts'
import { afterEach, expect, it, vi } from 'vitest'
import mediaPlugin, * as mediaExports from './web.ts'

vi.mock('@web/server/template-config.ts', () => ({
  templateConfig: { ai: { image: true, video: true }, plugins: { studio: {}, agents: {} } },
}))

afterEach(resetAppNav)

it('媒体只提供任务导航，不注册自由提示词生成工具', () => {
  for (const group of mediaPlugin.appNav) registerAppNav(group)
  const groups = resolveAppNav({ role: 'owner', readOnly: false, isPersonal: true })
  expect(groups.flatMap(({ items }) => items.map(({ id }) => id))).toEqual(['media-tasks'])
  expect(mediaExports).not.toHaveProperty('agentTools')
})
