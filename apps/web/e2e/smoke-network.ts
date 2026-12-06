import { DUMMY_TURNSTILE_TOKEN } from './turnstile.ts'

// 只在本地冒烟运行时隔离外部请求，收款由应用自身的模拟模式处理。
const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const body = init?.body as FormData
    return Response.json({ success: body.get('response') === DUMMY_TURNSTILE_TOKEN })
  }
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return originalFetch(input, init)
  throw new Error(`Smoke Worker blocked external fetch: ${url.origin}`)
}
