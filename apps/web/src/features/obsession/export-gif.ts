import type { GifRequest, GifResponse } from './gif.worker.ts'
import { drawScene, type SceneLabels, type SceneState } from './scene.ts'
import { gifSupported } from './support.ts'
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

// GIF 导出（openspec add-obsession-animation design D3）：主线程按帧号画 80 帧（10fps × 8 秒），逐帧交给同源 Worker。
// 默认 720×1280；分配失败（内存不够）时由调用方改用 360×640 重试，并如实标明尺寸。点击「Save GIF」时才加载本模块。

export const GIF_FPS = 10
export const GIF_SIZES = {
  full: { width: EXPORT_WIDTH, height: EXPORT_HEIGHT },
  small: { width: EXPORT_WIDTH / 2, height: EXPORT_HEIGHT / 2 },
} as const

export type GifError = 'unsupported' | 'memory' | 'failed' | 'cancelled'

export class GifExportError extends Error {
  constructor(readonly reason: GifError) {
    super(reason)
  }
}

export interface GifResult {
  blob: Blob
  width: number
  height: number
  frames: number
}

/** 设备内存很小时直接从小尺寸开始（navigator.deviceMemory 只有部分浏览器提供） */
export function preferSmallGif(): boolean {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return typeof memory === 'number' && memory > 0 && memory < 2
}

type Base = Omit<SceneState, 'progress' | 'pulse' | 'blink' | 'seconds'>

export async function exportGif(options: {
  state: Base
  target: number
  labels: SceneLabels
  /** 减少动态效果时成片里的装饰不浮动 */
  motion: boolean
  size: 'full' | 'small'
  signal: AbortSignal
  onProgress: (fraction: number) => void
}): Promise<GifResult> {
  if (!gifSupported()) throw new GifExportError('unsupported')
  const { width, height } = GIF_SIZES[options.size]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new GifExportError('unsupported')
  const scale = width / EXPORT_WIDTH
  const drawAt = (seconds: number) => {
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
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
  }
  const frameAt = (seconds: number) => {
    drawAt(seconds)
    return ctx.getImageData(0, 0, width, height).data
  }

  const frames = EXPORT_SECONDS * GIF_FPS
  // 调色板样本：首帧、末帧与中间几帧各取一份缩略像素
  const sampleCanvas = document.createElement('canvas')
  sampleCanvas.width = 90
  sampleCanvas.height = 160
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true })
  if (!sampleCtx) throw new GifExportError('unsupported')
  const picks = [0, 2, 3.5, 5, 6.2, EXPORT_SECONDS]
  const sample = new Uint8ClampedArray(90 * 160 * 4 * picks.length)
  picks.forEach((seconds, index) => {
    // 只读缩略画布，不读全尺寸像素
    drawAt(seconds)
    sampleCtx.clearRect(0, 0, 90, 160)
    sampleCtx.drawImage(canvas, 0, 0, 90, 160)
    sample.set(sampleCtx.getImageData(0, 0, 90, 160).data, index * 90 * 160 * 4)
  })

  const worker = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' })
  let pending: { resolve: (value: GifResponse) => void; reject: (error: unknown) => void } | null =
    null
  worker.onmessage = (event: MessageEvent<GifResponse>) => {
    const waiting = pending
    pending = null
    if (event.data.type === 'error') waiting?.reject(new GifExportError('failed'))
    else waiting?.resolve(event.data)
  }
  worker.onerror = () => {
    const waiting = pending
    pending = null
    waiting?.reject(new GifExportError('failed'))
  }
  const onAbort = () => {
    worker.terminate()
    const waiting = pending
    pending = null
    waiting?.reject(new GifExportError('cancelled'))
  }
  options.signal.addEventListener('abort', onAbort)
  const send = (message: GifRequest, transfer: Transferable[] = []) =>
    new Promise<GifResponse>((resolve, reject) => {
      if (options.signal.aborted) return reject(new GifExportError('cancelled'))
      pending = { resolve, reject }
      worker.postMessage(message, transfer)
    })

  try {
    await send({ type: 'start', width, height, delay: 1000 / GIF_FPS, sample }, [sample.buffer])
    for (let index = 0; index < frames; index++) {
      let pixels: Uint8ClampedArray
      try {
        pixels = frameAt(index / GIF_FPS)
      } catch {
        throw new GifExportError('memory')
      }
      await send({ type: 'frame', pixels }, [pixels.buffer])
      options.onProgress((index + 1) / (frames + 1))
      // 让出主线程，页面保持可响应
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const done = await send({ type: 'finish' })
    if (done.type !== 'done') throw new GifExportError('failed')
    options.onProgress(1)
    return {
      blob: new Blob([done.bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' }),
      width,
      height,
      frames,
    }
  } catch (error) {
    if (error instanceof GifExportError) throw error
    // 大块内存分配失败（RangeError）按内存不足处理
    throw new GifExportError(error instanceof RangeError ? 'memory' : 'failed')
  } finally {
    options.signal.removeEventListener('abort', onAbort)
    worker.terminate()
  }
}
