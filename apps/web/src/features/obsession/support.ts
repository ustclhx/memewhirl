// 导出能力检测（openspec add-obsession-animation design D3）：页面挂载后据此决定显示哪些保存按钮，
// 导出模块本身点击时才加载。

const VIDEO_TYPES = [
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp8',
  'video/webm',
] as const

/** 浏览器宣称能录的视频格式，按 MP4/H.264、MP4、WebM/VP8、WebM 的顺序；导出时逐个尝试到真正录得出、解得开为止 */
export function videoTypes(): string[] {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function')
    return []
  if (typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype))
    return []
  return VIDEO_TYPES.filter((type) => MediaRecorder.isTypeSupported(type))
}

/** 是否显示「Save video」：至少有一种宣称可录的格式 */
export function videoSupported(): boolean {
  return videoTypes().length > 0
}

export function gifSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof document !== 'undefined'
}
