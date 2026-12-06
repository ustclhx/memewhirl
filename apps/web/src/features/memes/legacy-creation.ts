import { createMiddleware } from '@tanstack/react-start'

/** 第一版的生成请求只经 submitMeme。旧入口在鉴权、读取绑定和预扣积分之前关闭。 */
export function legacyCreationNotFound() {
  return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
}

export const rejectLegacyCreation = createMiddleware({ type: 'function' }).server(() => {
  throw legacyCreationNotFound()
})
