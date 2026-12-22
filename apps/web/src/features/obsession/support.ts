// 导出能力检测（openspec add-obsession-animation design D3）：页面挂载后据此决定显示哪些保存按钮，
// 导出模块本身点击时才加载。

const VIDEO_TYPES = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp8',
  'video/webm',
] as const

/** 浏览器能录的第一种视频格式，按 MP4/H.264、MP4、WebM/VP8、WebM 的顺序；不能录时为 null */
export function pickVideoType(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function')
    return null
  if (typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype))
    return null
  return VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null
}

export function gifSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof document !== 'undefined'
}
