import { useEffect, useRef, useState } from 'react'
import { memePage } from '../config.ts'
import { memePageHref } from '../layout.ts'
import {
  copyPageLink,
  prepareShareFile,
  SHARE_FEEDBACK_MS,
  type ShareFeedback,
  type ShareMode,
  shareVideoFile,
} from '../share.ts'
import type { MemePublic } from '../types.ts'

/** 先准备真实附件，点击时才能在用户手势内直接调用系统分享。 */
export function useResultShare(downloadUrl: string | null, meme: MemePublic) {
  const [prepared, setPrepared] = useState<{ url: string; file: File } | null>(null)
  const [feedback, setFeedback] = useState<ShareFeedback>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    setPrepared(null)
    setFeedback('idle')
    if (
      downloadUrl &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function'
    ) {
      prepareShareFile(downloadUrl, meme.id, navigator, controller.signal)
        .then((file) => {
          if (file && !controller.signal.aborted) setPrepared({ url: downloadUrl, file })
        })
        .catch(() => {}) // 文件不可用时保留「Copy page link」
    }
    return () => {
      controller.abort()
      clearTimeout(timer.current)
    }
  }, [downloadUrl, meme.id])

  const file = prepared && prepared.url === downloadUrl ? prepared.file : null
  async function onShare() {
    const request = active.current
    const pageUrl = new URL(memePageHref(memePage(meme)), window.location.origin).href
    if (file) {
      const result = await shareVideoFile(navigator, file, pageUrl)
      if (result !== 'failed' || request?.signal.aborted) return
      setPrepared(null)
    }
    const next = await copyPageLink(navigator.clipboard, pageUrl)
    if (request?.signal.aborted) return
    setFeedback(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setFeedback('idle'), SHARE_FEEDBACK_MS)
  }
  const shareMode: ShareMode = file ? 'file' : 'link'
  return { shareMode, shareFeedback: feedback, onShare }
}
