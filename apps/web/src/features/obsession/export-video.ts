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

/** 成片时长与 8 秒相差超过这个秒数就不收（编码掉帧的格式会录出明显偏短的片子） */
const DURATION_TOLERANCE = 0.75

const cancelled = () => new VideoExportError('cancelled')

/**
 * 读回录出的文件：能解出画面尺寸、可播放时长接近 8 秒才算成功。
 * 取消时立即放弃并释放对象地址。录屏得到的 WebM 头里常没有时长（duration 为 Infinity），
 * 先跳到末尾让浏览器算出实际时长再读。
 */
function probe(blob: Blob, signal: AbortSignal): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const video = document.createElement('video')
    let size = { width: 0, height: 0 }
    const done = (error?: unknown) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      video.onloadedmetadata = null
      video.ondurationchange = null
      video.onerror = null
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      video.load()
      if (error) reject(error)
      else resolve(size)
    }
    const onAbort = () => done(cancelled())
    const timer = setTimeout(() => done(new Error('probe timeout')), 8000)
    const check = () => {
      if (!Number.isFinite(video.duration)) return false
      if (Math.abs(video.duration - EXPORT_SECONDS) > DURATION_TOLERANCE)
        done(new Error(`duration ${video.duration}`))
      else done()
      return true
    }
    signal.addEventListener('abort', onAbort)
    video.muted = true
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      // 先取尺寸：清掉 src 后 videoWidth/videoHeight 归零
      size = { width: video.videoWidth, height: video.videoHeight }
      if (size.width === 0) return done(new Error('no video track'))
      if (check()) return
      video.ondurationchange = () => {
        check()
      }
      video.currentTime = Number.MAX_SAFE_INTEGER
    }
    video.onerror = () => done(new Error('decode failed'))
    if (signal.aborted) onAbort()
    else video.src = url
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

/** 这种格式录不出、解不开或时长不对：换下一种格式重录 */
class TryNextFormat extends Error {}

export async function exportVideo(options: VideoOptions): Promise<VideoResult> {
  const types = videoTypes()
  if (types.length === 0) throw new VideoExportError('unsupported')
  for (const type of types) {
    if (options.signal.aborted) throw cancelled()
    try {
      return await recordOnce(type, options)
    } catch (error) {
      // 取消一律按取消结束，不再换格式重录
      if (options.signal.aborted) throw cancelled()
      if (!(error instanceof TryNextFormat)) throw error
    }
  }
  throw new VideoExportError('failed')
}

/** 用一种格式录 8 秒；构造、启动、录制出错，或录出的文件解不开、时长不对时抛 TryNextFormat */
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
  // 所有结束路径（正常结束、取消、切后台、同步或异步出错）都走这里：先停帧回调、定时器和后台监听，
  // 再停录制器；正常结束要等最后一次 dataavailable 之后的 stop 事件。取消监听留到本次录制完全结束
  const end = (reason: VideoError | 'next' | null) => {
    if (settled) {
      // 已在等 stop 事件时点了取消：不再等，直接按取消结束
      if (reason === 'cancelled') {
        failure = reason
        resolveStopped()
      }
      return
    }
    settled = true
    failure = reason
    cancelAnimationFrame(frame)
    clearTimeout(endTimer)
    document.removeEventListener('visibilitychange', onVisibility)
    if (recorder.state === 'inactive') return resolveStopped()
    try {
      recorder.stop()
    } catch {
      return resolveStopped()
    }
    // 部分浏览器出错后不再派发 stop 事件，正常结束也不无限等：最多再等 2 秒，之后由探测判断文件是否完整
    guardTimer = setTimeout(resolveStopped, 2000)
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') end('background')
  }
  const onAbort = () => end('cancelled')
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  recorder.onstop = () => {
    // 不是我们叫停的（如画面轨被浏览器结束）：录出的片子不完整，换下一种格式
    if (!settled) end('next')
    resolveStopped()
  }
  recorder.onerror = () => end('next')
  document.addEventListener('visibilitychange', onVisibility)
  options.signal.addEventListener('abort', onAbort)

  if (options.signal.aborted) end('cancelled')
  else {
    try {
      recorder.start(1000)
      const started = performance.now()
      const tick = () => {
        // 帧回调里的异常（绘制、进度回调）同样走统一清理，按导出失败结束
        try {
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
        } catch {
          end('failed')
        }
      }
      frame = requestAnimationFrame(tick)
    } catch {
      end('next')
    }
  }
  try {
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
    const size = await probe(blob, options.signal).catch((error: unknown) => {
      throw error instanceof VideoExportError ? error : new TryNextFormat()
    })
    // 探测完成与点取消可能同在一轮：发布结果前再看一次
    if (options.signal.aborted) throw cancelled()
    return { blob, ...formatOf(blob.type), ...size }
  } finally {
    clearTimeout(guardTimer)
    options.signal.removeEventListener('abort', onAbort)
  }
}
