// 仅把明确的 Buy 点击带过登录跳转。直接访问、预加载或刷新链接时不会发起结账。
const storageKey = 'memewhirl:buy-pack'

export function rememberPackClick(pack: string) {
  try {
    sessionStorage.setItem(storageKey, pack)
  } catch {
    // 浏览器禁用存储时，账单页仍提供所选积分包的购买按钮。
  }
}

export function takePackClick(pack: string) {
  try {
    if (sessionStorage.getItem(storageKey) !== pack) return false
    sessionStorage.removeItem(storageKey)
    return true
  } catch {
    return false
  }
}

export function packSearch(search: Record<string, unknown>): { pack?: string } {
  return typeof search.pack === 'string' && /^[a-z0-9_-]{1,100}$/.test(search.pack)
    ? { pack: search.pack }
    : {}
}
