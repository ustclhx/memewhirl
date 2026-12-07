// 付款回跳页：付款通知通常几秒内处理完，页面按账单数据判断是否已到账；
// 超过 RETURN_SLOW_MS 仍未到账时改为「慢了但不会丢、别重复付款」的说明，继续在后台检查。
export const RETURN_POLL_MS = 3_000
export const RETURN_SLOW_MS = 45_000
export const RETURN_STOP_MS = 10 * 60_000
// 回到本页前付款就已入账也算到账（通知可能先于页面加载处理完）
const LANDED_WINDOW_MS = 30 * 60_000

export type ReturnStatus = 'checking' | 'received' | 'slow'

export function returnStatus(
  payments: readonly { readonly paidAt: string | Date }[],
  openedAt: number,
  now: number,
): ReturnStatus {
  if (payments.some((p) => new Date(p.paidAt).getTime() >= openedAt - LANDED_WINDOW_MS))
    return 'received'
  return now - openedAt >= RETURN_SLOW_MS ? 'slow' : 'checking'
}
