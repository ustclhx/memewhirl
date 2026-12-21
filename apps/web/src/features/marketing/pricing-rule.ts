import { useEffect, useState } from 'react'
import type { FreeLaneRule } from '../memes/queue-copy.ts'
import { getPublicFreeLaneRule } from '../memes/queue-rule.functions.ts'

/**
 * 定价页确认过的排队规则：首读没确认（null，如读取超时）时水合后补读一次。
 * 常见问题与它的 FAQPage 都按这个值渲染；确认前不列排队这一问，不把默认规则当成购买权益承诺给访客
 */
export function useConfirmedRule(initial: FreeLaneRule | null) {
  const [rule, setRule] = useState(initial)
  useEffect(() => {
    setRule(initial)
    if (initial) return
    let active = true
    getPublicFreeLaneRule().then(
      (next) => {
        if (active && next) setRule(next)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [initial])
  return rule
}
