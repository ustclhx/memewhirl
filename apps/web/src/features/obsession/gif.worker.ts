/// <reference path="./gifenc.d.ts" />
import { applyPalette, type Encoder, GIFEncoder, type Palette, quantize } from 'gifenc'

// GIF 编码 Worker（openspec add-obsession-animation design D3）：同源模块 Worker，只在点击「Save GIF」时创建。
// 主线程先送调色板样本，再逐帧送像素（转移所有权），每帧确认后主线程才画下一帧，内存里只有一帧原始像素。
// 不发任何网络请求。

export type GifRequest =
  | { type: 'start'; width: number; height: number; delay: number; sample: Uint8ClampedArray }
  | { type: 'frame'; pixels: Uint8ClampedArray }
  | { type: 'finish' }

export type GifResponse =
  | { type: 'ready' }
  | { type: 'frame-done' }
  | { type: 'done'; bytes: Uint8Array }
  | { type: 'error' }

// 应用的类型检查用 DOM 库，这里只声明 Worker 全局里用到的两个成员
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<GifRequest>) => void) | null
  postMessage(message: GifResponse, transfer: Transferable[]): void
}
let encoder: Encoder | null = null
let palette: Palette = []
let size = { width: 0, height: 0, delay: 100 }
let frames = 0

const reply = (message: GifResponse, transfer: Transferable[] = []) =>
  scope.postMessage(message, transfer)

scope.onmessage = (event: MessageEvent<GifRequest>) => {
  const message = event.data
  try {
    if (message.type === 'start') {
      size = { width: message.width, height: message.height, delay: message.delay }
      palette = quantize(message.sample, 256)
      encoder = GIFEncoder()
      frames = 0
      reply({ type: 'ready' })
    } else if (message.type === 'frame' && encoder) {
      const index = applyPalette(message.pixels, palette)
      // 全局调色板与 repeat 0（无限循环）只写在第一帧；后续帧沿用全局表，不再写局部调色板
      encoder.writeFrame(
        index,
        size.width,
        size.height,
        frames === 0 ? { palette, delay: size.delay, repeat: 0 } : { delay: size.delay },
      )
      frames++
      reply({ type: 'frame-done' })
    } else if (message.type === 'finish' && encoder) {
      encoder.finish()
      const bytes = encoder.bytes()
      encoder = null
      reply({ type: 'done', bytes }, [bytes.buffer])
    }
  } catch {
    encoder = null
    reply({ type: 'error' })
  }
}
