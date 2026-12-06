// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// 文字对话开关的服务端守卫：ai.text.enabled 关闭时，站内对话的每个服务端入口都返回 404，
// 不能只靠隐藏导航（登录用户仍可直达地址或调用接口）。这里按源码逐个入口检查，新增入口漏接守卫时失败。
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

it('会话管理与对象对话的每个 server function 都经 withAiText 中间件', () => {
  for (const file of ['./conversations.functions.ts', './subject-chat.functions.ts']) {
    const source = read(file)
    const functions = source.match(/createServerFn\(/g)?.length ?? 0
    const gated = source.match(/\.middleware\(\[withAiText, /g)?.length ?? 0
    expect(functions, file).toBeGreaterThan(0)
    // 修法：.middleware([withAiText, withWorkspace])（apps/web/src/server/feature-gates.ts）
    expect(gated, file).toBe(functions)
  }
})

it('选文字模型与发送、停止、公开补全接口都检查文字对话开关', () => {
  expect(read('./model-picker.functions.ts')).toMatch(
    /if \(data\.kind === 'text'\) await rejectWithoutAiText\(\)/,
  )
  for (const route of [
    '../../routes/api/ai/chat.ts',
    '../../routes/api/ai/chat.stop.ts',
    '../../routes/api/ai/chat.$messageId.stop.ts',
    '../../routes/api/v1/chat/completions.ts',
  ])
    expect(read(route), route).toMatch(
      /if \(!aiTextEnabled\(\)\) return new Response\('Not Found', \{ status: 404 \}\)/,
    )
  for (const route of [
    '../../routes/app/$slug/chat/index.tsx',
    '../../routes/app/$slug/chat/$conversationId.tsx',
    '../../routes/app/$slug/chat/context.tsx',
  ])
    expect(read(route), route).toMatch(
      /beforeLoad: \(\) => \{\s*if \(!aiTextEnabled\(\)\) throw notFound\(\)/,
    )
  // 站内与公开 API 共用的发送入口自身也拒绝，路由漏判时不会预扣或调模型
  expect(read('./chat.ts')).toMatch(
    /if \(!textConfig\.enabled\) throw new AppError\('NOT_FOUND', 'Not found', \{ status: 404 \}\)/,
  )
})
