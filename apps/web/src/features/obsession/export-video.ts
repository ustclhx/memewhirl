import { drawScene, type SceneLabels, type SceneState } from './scene.ts'
import { videoTypes } from './support.ts'
import {
  beatPulse,
  EXPORT_HEIGHT,
  EXPORT_SECONDS,
  EXPORT_WIDTH,
  exportBeatAt,
  exportBlinkAt,
  exportProgressAt,
  RAMP_SECONDS,
} from './timeline.ts'

// 视频导出（openspec add-obsession-animation design D3）：720×1280 画布 captureStream(24) 交给 MediaRecorder，
// 不接任何音轨。按顺序逐个尝试浏览器宣称支持的格式，以实际录出且能解码的那一种为准。点击「Save video」时才加载本模块。

export type VideoError = 'unsupported' | 'background' | 'failed' | 'cancelled'

export class VideoExportError extends Error {
  constructor(readonly reason: VideoError) {
    super(reason)
  }
}

export interface VideoResult {
  blob: Blob
  /** 「MP4」或「WebM」 */
  format: string
  extension: 'mp4' | 'webm'
  width: number
  height: number
}

function formatOf(type: string): Pick<VideoResult, 'format' | 'extension'> {
  return type.startsWith('video/mp4')
    ? { format: 'MP4', extension: 'mp4' }
    : { format: 'WebM', extension: 'webm' }
}

/** 读回录出的文件：能解出画面尺寸才算成功 */
function probe(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const video = document.createElement('video')
    const done = (error?: unknown) => {
      clearTimeout(timer)
      // 先取尺寸再清来源：清掉 src 后 videoWidth/videoHeight 归零
      const size = { width: video.videoWidth, height: video.videoHeight }
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      video.load()
      if (error) reject(error)
      else resolve(size)
    }
    const timer = setTimeout(() => done(new Error('probe timeout')), 8000)
    video.muted = true
    video.preload = 'metadata'
    video.onloadedmetadata = () =>
      video.videoWidth > 0 ? done() : done(new Error('no video track'))
    video.onerror = () => done(new Error('decode failed'))
    video.src = url
  })
}

interface VideoOptions {
  state: Omit<SceneState, 'progress' | 'pulse' | 'blink' | 'seconds'>
  target: number
  labels: SceneLabels
  /** 减少动态效果时成片里的装饰不浮动 */
  motion: boolean
  signal: AbortSignal
  onProgress: (fraction: number) => void
}

/** 这种格式录不出或解不开：换下一种格式重录 */
class TryNextFormat extends Error {}

export async function exportVideo(options: VideoOptions): Promise<VideoResult> {
  const types = videoTypes()
  if (types.length === 0) throw new VideoExportError('unsupported')
  for (const type of types) {
    try {
      return await recordOnce(type, options)
    } catch (error) {
      if (!(error instanceof TryNextFormat)) throw error
    }
  }
  throw new VideoExportError('failed')
}

/** 用一种格式录 8 秒；构造、启动、录制出错或录出的文件解不开时抛 TryNextFormat */
async function recordOnce(type: string, options: VideoOptions): Promise<VideoResult> {
  const canvas = document.createElement('canvas')
  canvas.width = EXPORT_WIDTH
  canvas.height = EXPORT_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new VideoExportError('unsupported')
  const draw = (seconds: number) =>
    drawScene(
      ctx,
      {
        ...options.state,
        progress: exportProgressAt(seconds, options.target),
        pulse: beatPulse(exportBeatAt(seconds, options.target)),
        blink: exportBlinkAt(seconds, options.target),
        // 装饰时钟与播放时钟同为从零开始，最后一秒停在第 7 秒，成片末秒定格
        seconds: options.motion ? Math.min(seconds, RAMP_SECONDS) : 0,
      },
      options.labels,
    )
  draw(0)
  const stream = canvas.captureStream(24)
  // 只取画面轨：成片无音轨
  for (const track of stream.getAudioTracks()) stream.removeTrack(track)
  const stopTracks = () => {
    for (const track of stream.getTracks()) track.stop()
  }
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5_000_000 })
  } catch {
    stopTracks()
    throw new TryNextFormat()
  }

  const chunks: Blob[] = []
  let frame = 0
  let endTimer: ReturnType<typeof setTimeout> | undefined
  let guardTimer: ReturnType<typeof setTimeout> | undefined
  let settled = false
  let failure: VideoError | 'next' | null = null
  let resolveStopped = () => {}
  const stopped = new Promise<void>((resolve) => {
    resolveStopped = resolve
  })
  // 所有结束路径（正常结束、取消、切后台、同步或异步出错）都走这里：先停帧回调、定时器和监听，
  // 再停录制器；正常结束要等最后一次 dataavailable 之后的 stop 事件
  const end = (reason: VideoError | 'next' | null) => {
    if (settled) return
    settled = true
    failure = reason
    cancelAnimationFrame(frame)
    clearTimeout(endTimer)
    document.removeEventListener('visibilitychange', onVisibility)
    options.signal.removeEventListener('abort', onAbort)
    if (recorder.state === 'inactive') return resolveStopped()
    try {
      recorder.stop()
    } catch {
      return resolveStopped()
    }
    // 出错后部分浏览器不再派发 stop 事件：最多再等 2 秒
    if (reason) guardTimer = setTimeout(resolveStopped, 2000)
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') end('background')
  }
  const onAbort = () => end('cancelled')
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  recorder.onstop = () => resolveStopped()
  recorder.onerror = () => end('next')
  document.addEventListener('visibilitychange', onVisibility)
  options.signal.addEventListener('abort', onAbort)

  if (options.signal.aborted) end('cancelled')
  else {
    try {
      recorder.start(1000)
      const started = performance.now()
      const tick = () => {
        const seconds = (performance.now() - started) / 1000
        if (seconds >= EXPORT_SECONDS) {
          draw(EXPORT_SECONDS)
          options.onProgress(1)
          // 末帧再留一小段，确保最后一帧被编码
          endTimer = setTimeout(() => end(null), 120)
          return
        }
        draw(seconds)
        options.onProgress(seconds / EXPORT_SECONDS)
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    } catch {
      end('next')
    }
  }
  await stopped
  clearTimeout(guardTimer)
  recorder.ondataavailable = null
  recorder.onstop = null
  recorder.onerror = null
  stopTracks()

  if (failure === 'next') throw new TryNextFormat()
  if (failure) throw new VideoExportError(failure)
  const blob = new Blob(chunks, { type: recorder.mimeType || type })
  if (blob.size === 0) throw new TryNextFormat()
  const size = await probe(blob).catch(() => {
    throw new TryNextFormat()
  })
  return { blob, ...formatOf(blob.type), ...size }
}
