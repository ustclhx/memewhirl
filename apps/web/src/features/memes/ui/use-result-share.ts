import { firstFrameSrc } from '@memewhirl/ui'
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
  // 结果视频没有封面图，Safari 要带起始片段才显示首帧，但会把整段视频下载完。能系统分享的浏览器本来就
  // 下载整段作附件，直接用这份文件显示首帧和播放，不再下载第二遍；下载完成前先用原地址。
  const [videoSrc, setVideoSrc] = useState(downloadUrl)
  const [feedback, setFeedback] = useState<ShareFeedback>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    let objectUrl: string | undefined
    setPrepared(null)
    setFeedback('idle')
    setVideoSrc(downloadUrl)
    const withoutFile = () => {
      if (downloadUrl && !controller.signal.aborted) setVideoSrc(firstFrameSrc(downloadUrl))
    }
    if (
      downloadUrl &&
      typeof navigator.canShare === 'function' &&
      typeof navigator.share === 'function'
    ) {
      prepareShareFile(downloadUrl, meme.id, navigator, controller.signal)
        .then((file) => {
          if (!file) return withoutFile()
          if (controller.signal.aborted) return
          objectUrl = URL.createObjectURL(file)
          setPrepared({ url: downloadUrl, file })
          setVideoSrc(firstFrameSrc(objectUrl))
        })
        .catch(withoutFile) // 文件不可用时保留「Copy page link」
    } else withoutFile()
    return () => {
      controller.abort()
      clearTimeout(timer.current)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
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
  return { videoSrc, shareMode, shareFeedback: feedback, onShare }
}
