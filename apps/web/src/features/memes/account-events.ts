import { markSignedIn } from '../i18n/home-locale.ts'
import type { MemeAccount } from './account.functions.ts'

// 生成页读到账户后通知页头：登录后直接回到 /create 时还没有登录信号，页头据此改为显示余额与「My videos」
const EVENT = 'memewhirl:account'

export function publishAccount(account: MemeAccount | null) {
  if (account) markSignedIn()
  window.dispatchEvent(new CustomEvent<MemeAccount | null>(EVENT, { detail: account }))
}

export function onAccount(listener: (account: MemeAccount | null) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<MemeAccount | null>).detail)
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}
