import { drawScene, type SceneLabels, type SceneState } from './scene.ts'
import { pickVideoType } from './support.ts'
import {
  beatPulse,
  EXPORT_HEIGHT,
  EXPORT_SECONDS,
  EXPORT_WIDTH,
  exportBeatAt,
  exportBlinkAt,
  exportProgressAt,
} from './timeline.ts'

// 视频导出（openspec add-obsession-animation design D3）：720×1280 画布 captureStream(24) 交给 MediaRecorder，
// 不接任何音轨。按顺序取浏览器支持的格式，以实际录出且能解码的结果为准。点击「Save video」时才加载本模块。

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
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      video.load()
      if (error) reject(error)
      else resolve({ width: video.videoWidth, height: video.videoHeight })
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

export async function exportVideo(options: {
  state: Omit<SceneState, 'progress' | 'pulse' | 'blink' | 'seconds'>
  target: number
  labels: SceneLabels
  /** 减少动态效果时成片里的装饰不浮动 */
  motion: boolean
  signal: AbortSignal
  onProgress: (fraction: number) => void
}): Promise<VideoResult> {
  const type = pickVideoType()
  if (!type) throw new VideoExportError('unsupported')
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
        seconds: options.motion ? seconds : 0,
      },
      options.labels,
    )
  draw(0)
  const stream = canvas.captureStream(24)
  // 只取画面轨：成片无音轨
  for (const track of stream.getAudioTracks()) stream.removeTrack(track)
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5_000_000 })
  } catch {
    for (const track of stream.getTracks()) track.stop()
    throw new VideoExportError('unsupported')
  }
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve()
    recorder.onerror = () => reject(new VideoExportError('failed'))
  })

  let failure: VideoError | null = null
  let frame = 0
  const finish = (reason: VideoError | null) => {
    if (failure === null && reason) failure = reason
    cancelAnimationFrame(frame)
    document.removeEventListener('visibilitychange', onVisibility)
    options.signal.removeEventListener('abort', onAbort)
    if (recorder.state !== 'inactive') recorder.stop()
    for (const track of stream.getTracks()) track.stop()
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') finish('background')
  }
  const onAbort = () => finish('cancelled')
  document.addEventListener('visibilitychange', onVisibility)
  options.signal.addEventListener('abort', onAbort)
  if (options.signal.aborted) {
    finish('cancelled')
    throw new VideoExportError('cancelled')
  }

  {
    recorder.start(1000)
    const started = performance.now()
    const tick = () => {
      const seconds = (performance.now() - started) / 1000
      if (seconds >= EXPORT_SECONDS) {
        draw(EXPORT_SECONDS)
        options.onProgress(1)
        // 末帧再留一小段，确保最后一帧被编码
        setTimeout(() => finish(null), 120)
        return
      }
      draw(seconds)
      options.onProgress(seconds / EXPORT_SECONDS)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }
  await stopped.catch(() => {
    failure ??= 'failed'
  })
  if (failure) throw new VideoExportError(failure)
  const blob = new Blob(chunks, { type: recorder.mimeType || type })
  if (blob.size === 0) throw new VideoExportError('failed')
  const size = await probe(blob).catch(() => {
    throw new VideoExportError('failed')
  })
  return { blob, ...formatOf(blob.type), ...size }
}
