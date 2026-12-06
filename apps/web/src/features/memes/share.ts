/**
 * 结果页的分享按钮（视觉规格末节「结果页的分享按钮」，2026-12-04 定）：
 * - 设备能用系统分享发文件时，按钮写 Share，分享视频文件本身，附「Made with MemeWhirl」和本梗页面地址；
 * - 不能发文件时，按钮写 Copy page link，复制本梗页面地址；复制后文字变 Copied 两秒，失败变 Couldn't copy 两秒；
 * - 用户取消系统分享时什么都不显示。不生成视频的公开链接。
 */
export type ShareMode = 'file' | 'link'
export type ShareFeedback = 'idle' | 'copied' | 'copy-failed'

/** 超过此大小不经系统分享发文件（多数平台对附件有上限），改为复制页面地址 */
export const SHARE_FILE_MAX_BYTES = 50 * 1024 * 1024
export const SHARE_FEEDBACK_MS = 2000

interface ShareNavigator {
  canShare?: (data: ShareData) => boolean
  share?: (data: ShareData) => Promise<void>
}

/** 已下载的视频能否发：类型是 mp4、不超过上限、系统确认能发这个文件 */
export function canShareVideo(nav: ShareNavigator | undefined, file: File): boolean {
  if (file.type !== 'video/mp4' || file.size > SHARE_FILE_MAX_BYTES) return false
  try {
    return Boolean(nav?.canShare?.({ files: [file] }))
  } catch {
    return false
  }
}

// 顺着 MP4 的轨道目录读编码标记。mdat 是压缩的视频内容，跳过它，避免把偶然出现的 avc1 当作编码。
function hasAvcTrack(bytes: DataView): boolean {
  const path = ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd']
  function contains(start: number, end: number, depth: number): boolean {
    for (let offset = start; offset + 8 <= end; ) {
      const label = String.fromCharCode(...new Uint8Array(bytes.buffer, offset + 4, 4))
      let size = bytes.getUint32(offset)
      let header = 8
      if (size === 1) {
        if (offset + 16 > end) return false
        size = Number(bytes.getBigUint64(offset + 8))
        header = 16
      } else if (size === 0) size = end - offset
      if (size < header || size > end - offset) return false
      if (depth === path.length && (label === 'avc1' || label === 'avc3')) return true
      if (label === path[depth]) {
        // stsd 的版本、标志与项目数占 8 字节，其后才是编码条目。
        const children = offset + header + (label === 'stsd' ? 8 : 0)
        if (contains(children, offset + size, depth + 1)) return true
      }
      offset += size
    }
    return false
  }
  return contains(0, bytes.byteLength, 0)
}

export async function prepareShareFile(
  url: string,
  memeId: string,
  nav: ShareNavigator,
  signal: AbortSignal,
): Promise<File | null> {
  const response = await fetch(url, { signal })
  const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (
    !response.ok ||
    !response.body ||
    mime !== 'video/mp4' ||
    Number(response.headers.get('content-length')) > SHARE_FILE_MAX_BYTES
  ) {
    await response.body?.cancel()
    return null
  }
  // 签名下载地址可能没有 Content-Length。读满上限就取消，避免在手机上缓存超大附件。
  const reader = response.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > SHARE_FILE_MAX_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const file = new File(chunks, `memewhirl-${memeId}.mp4`, { type: mime })
  if (!canShareVideo(nav, file)) return null
  return hasAvcTrack(new DataView(await file.arrayBuffer())) ? file : null
}

export const SHARE_TEXT = 'Made with MemeWhirl'

/** 调起系统分享；用户取消（AbortError）返回 'cancelled'，其他失败返回 'failed' */
export async function shareVideoFile(
  nav: ShareNavigator,
  file: File,
  pageUrl: string,
): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    // 带文件分享时不少应用会丢掉 url 字段，地址写进文字里；不再另传 url，避免同一地址出现两次
    if (!nav.share) return 'failed'
    await nav.share({ files: [file], text: `${SHARE_TEXT} ${pageUrl}` })
    return 'shared'
  } catch (error) {
    return error && typeof error === 'object' && 'name' in error && error.name === 'AbortError'
      ? 'cancelled'
      : 'failed'
  }
}

/** 复制页面地址，结果用于按钮上两秒的反馈文字 */
export async function copyPageLink(
  clipboard: Pick<Clipboard, 'writeText'> | undefined,
  pageUrl: string,
): Promise<ShareFeedback> {
  try {
    if (!clipboard) return 'copy-failed'
    await clipboard.writeText(pageUrl)
    return 'copied'
  } catch {
    return 'copy-failed'
  }
}
