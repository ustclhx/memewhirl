// 滑块动画的时间线（openspec add-obsession-animation design D1）：只做数学，不碰画布与 DOM，预览与导出共用。
// 画面由「部件 + 8 档关键姿态 + 进度插值」驱动：八档姿态与局部路径来自设计稿（art-data.ts），这里负责取值与插值。

/** 8 档表情，顺序即进度顺序；名称经消息键显示（obsession_level_<id>） */
export const LEVELS = [
  'disgust',
  'neutral',
  'okay',
  'like',
  'love',
  'lovesick',
  'obsessed',
  'really_obsessed',
] as const
export type LevelId = (typeof LEVELS)[number]

/** 八档的进度节点（设计稿 expressions.json） */
export const NODES = [0, 14, 29, 43, 57, 71, 86, 100] as const

/** 模拟心率：0% 为 62，100% 为 196（只是动画效果） */
export const BPM_MIN = 62
export const BPM_MAX = 196

/** 成片：720×1280，前 7 秒从 0 升到选定值，最后 1 秒停住 */
export const EXPORT_WIDTH = 720
export const EXPORT_HEIGHT = 1280
export const EXPORT_SECONDS = 8
export const RAMP_SECONDS = 7

export function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0
  return Math.min(100, Math.max(0, progress))
}

/** 进度对应的档位：取最近的节点，正好在两节点中间时取后者 */
export function levelIndex(progress: number): number {
  const p = clampProgress(progress)
  let best = 0
  for (let i = 1; i < NODES.length; i++) {
    if (Math.abs((NODES[i] as number) - p) <= Math.abs((NODES[best] as number) - p)) best = i
  }
  return best
}

export function levelAt(progress: number): LevelId {
  return LEVELS[levelIndex(progress)] as LevelId
}

/** 模拟心率（整数）：round(62 + 1.34p) */
export function bpmAt(progress: number): number {
  return Math.round(BPM_MIN + ((BPM_MAX - BPM_MIN) * clampProgress(progress)) / 100)
}

/** s(u) = u²(3 − 2u)：节点之间与导出升程共用的缓动 */
export const smoothstep = (u: number) => {
  const x = Math.min(1, Math.max(0, u))
  return x * x * (3 - 2 * x)
}

/** 进度落在哪两档之间，以及缓动后的局部比例 */
export function segmentAt(progress: number): { lower: number; upper: number; t: number } {
  const p = clampProgress(progress)
  let lower = 0
  while (lower < NODES.length - 2 && p > (NODES[lower + 1] as number)) lower++
  const a = NODES[lower] as number
  const b = NODES[lower + 1] as number
  return { lower, upper: lower + 1, t: smoothstep((p - a) / (b - a)) }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const NUMBER = /-?\d*\.?\d+(?:e-?\d+)?/gi
const compiled = new Map<string, { parts: string[]; nums: number[] }>()
function compile(d: string) {
  let entry = compiled.get(d)
  if (!entry) {
    entry = { parts: d.split(NUMBER), nums: (d.match(NUMBER) ?? []).map(Number) }
    compiled.set(d, entry)
  }
  return entry
}

/** 两条命令与点序相同的路径按坐标插值；结构不同（数据有误）时按比例取较近的一条 */
export function lerpPath(a: string, b: string, t: number): string {
  if (t <= 0 || a === b) return a
  if (t >= 1) return b
  const from = compile(a)
  const to = compile(b)
  if (from.nums.length !== to.nums.length) return t < 0.5 ? a : b
  let out = from.parts[0] ?? ''
  for (let i = 0; i < from.nums.length; i++) {
    const value = lerp(from.nums[i] as number, to.nums[i] as number, t)
    out += `${Math.round(value * 100) / 100}${from.parts[i + 1] ?? ''}`
  }
  return out
}

/** 在八档关键帧之间插值：数值线性插值、路径按坐标插值、数组（颜色）逐项插值 */
export function interpolateKeys<T extends object>(keys: readonly T[], progress: number): T {
  const { lower, upper, t } = segmentAt(progress)
  const a = keys[lower] as T
  const b = keys[upper] as T
  const out = {} as Record<string, unknown>
  for (const [name, value] of Object.entries(a)) {
    const other = (b as Record<string, unknown>)[name]
    if (typeof value === 'number') out[name] = lerp(value, other as number, t)
    else if (typeof value === 'string') out[name] = lerpPath(value, other as string, t)
    else if (Array.isArray(value))
      out[name] = value.map((item: number, index) =>
        lerp(item, (other as number[])[index] ?? item, t),
      )
    else out[name] = value
  }
  return out as T
}

/** 成片第 t 秒的进度：round(目标 × s(min(t/7, 1)))，7–8 秒停在目标 */
export function exportProgressAt(seconds: number, target: number): number {
  return Math.round(clampProgress(target) * smoothstep(Math.max(0, seconds) / RAMP_SECONDS))
}

/**
 * 成片第 t 秒的心跳相位（拍数）：每帧按当时心率前进，最后一秒停住。
 * 固定步长数值积分，同一时刻结果确定，视频与 GIF 逐帧一致。
 */
export function exportBeatAt(seconds: number, target: number): number {
  const end = Math.min(Math.max(0, seconds), RAMP_SECONDS)
  const step = 1 / 240
  let beats = 0
  let t = 0
  while (t + step <= end) {
    beats += (bpmAt(exportProgressAt(t + step / 2, target)) / 60) * step
    t += step
  }
  return beats + (bpmAt(exportProgressAt(end, target)) / 60) * (end - t)
}

/**
 * 心跳缩放：一拍里先大跳后小跳（扑通、扑通），其余时间静止。`beats` 为相位（拍数）。
 * 返回 0–1 的跳动强度，画面按它放大心形图标。
 */
export function beatPulse(beats: number): number {
  const phase = beats - Math.floor(beats)
  const bump = (center: number, width: number, height: number) => {
    const x = (phase - center) / width
    return Math.abs(x) >= 1 ? 0 : height * (1 - x * x) ** 2
  }
  return Math.max(bump(0.08, 0.08, 1), bump(0.26, 0.07, 0.55))
}

/** 眨眼：约每 3.2 秒眨一次，持续 0.16 秒；返回闭眼程度 0–1 */
export function blinkAt(seconds: number): number {
  const period = 3.2
  const duration = 0.16
  const local = (((seconds - 1.1) % period) + period) % period
  if (local >= duration) return 0
  return Math.sin((local / duration) * Math.PI)
}

/** 成片里的眨眼：只在目标为 0 时的前 7 秒保留（画面其余部分不动时仍有生气） */
export function exportBlinkAt(seconds: number, target: number): number {
  return clampProgress(target) === 0 && seconds < RAMP_SECONDS ? blinkAt(seconds) : 0
}
