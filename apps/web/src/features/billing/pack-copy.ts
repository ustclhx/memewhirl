import { m } from '../../paraglide/messages.js'
import { getLocale } from '../../paraglide/runtime.js'
import { memes } from '../memes/config.ts'
import type { MemePublic } from '../memes/types.ts'

export function estimatePackVideos(
  credits: number,
  catalog: readonly Pick<MemePublic, 'credits'>[] = memes,
): number | null {
  const minimum = Math.min(...catalog.map((meme) => meme.credits).filter((cost) => cost > 0))
  return Number.isFinite(minimum) ? Math.floor(credits / minimum) : null
}

export function packCreditDetail(name: string, credits: number): string | null {
  const locale = getLocale()
  const localizedCount = new Intl.NumberFormat(locale).format(credits)
  const amount = m.billing_page_pack_amount({ count: localizedCount })
  // 目录名称可能以英文保留；有独立名称的积分包仍须显示积分数。
  const englishCount = new Intl.NumberFormat('en').format(credits)
  const title = name.trim().toLocaleLowerCase(locale)
  if ([amount.toLocaleLowerCase(locale), `${englishCount} credits`].includes(title)) return null
  return amount
}
