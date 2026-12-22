import { type CharacterId, HUD, type IconId } from './art.ts'
import {
  CHARACTER_ART,
  CLOSE_UP,
  EYE_KEYS,
  EYES_BLUSH_X,
  EYES_STAGE,
  FACE,
  ICON_ART,
  KEYS,
  STAGE,
} from './art-data.ts'
import type { ArtNode, CharacterKey, EyeKey } from './art-types.ts'
import {
  bpmAt,
  EXPORT_HEIGHT,
  EXPORT_WIDTH,
  interpolateKeys,
  type LevelId,
  levelAt,
  NODES,
} from './timeline.ts'

// 画布绘制（openspec add-obsession-animation design D1）：预览与导出同一函数，坐标固定为 720×1280，
// 调用方用变换缩放到实际像素。造型来自设计稿（art-data.ts），只用 Canvas 2D 与 Path2D，不读 DOM、不发请求。

export type SceneMode = 'character' | 'eyes'

export type Bubble =
  | { kind: 'text'; text: string }
  | { kind: 'initial'; letter: string }
  | { kind: 'icon'; icon: IconId }

export interface SceneState {
  mode: SceneMode
  character: CharacterId
  /** 角色模式的思想气泡内容；null 时气泡留空 */
  bubble: Bubble | null
  /** 双眼特写模式画在瞳孔里的字母，空串时不画 */
  letter: string
  /** 0–100 */
  progress: number
  /** 心跳跳动强度 0–1（timeline.beatPulse） */
  pulse: number
  /** 眨眼闭合程度 0–1 */
  blink: number
  /** 装饰轻微浮动的时钟（秒）；减少动态效果时传 0 */
  seconds: number
}

/** 画进画面的文字：由页面按消息键传入 */
export interface SceneLabels {
  level: (id: LevelId) => string
  bpm: (value: number) => string
  watermark: string
}

export const DISPLAY_FONT = 'Anton, "Archivo Variable", system-ui, sans-serif'
export const BODY_FONT = '"Archivo Variable", system-ui, sans-serif'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const paths = new Map<string, Path2D>()
function path(d: string): Path2D {
  let cached = paths.get(d)
  if (!cached) {
    cached = new Path2D(d)
    if (paths.size > 4000) paths.clear()
    paths.set(d, cached)
  }
  return cached
}

const DEG = Math.PI / 180

function applyTransform(ctx: Ctx, tf: readonly number[]) {
  ctx.translate(tf[0] ?? 0, tf[1] ?? 0)
  if (tf[2]) ctx.rotate(tf[2] * DEG)
  ctx.scale(tf[3] ?? 1, tf[4] ?? 1)
}

/** 按 SVG 语义画一个节点：未写填充时填黑，描边用圆角端点与拐角 */
function drawNode(ctx: Ctx, node: ArtNode) {
  if (node.k === 'g') {
    ctx.save()
    if (node.tf) applyTransform(ctx, node.tf)
    if (node.o !== undefined) ctx.globalAlpha *= node.o
    for (const child of node.c) drawNode(ctx, child)
    ctx.restore()
    return
  }
  let shape: Path2D
  if (node.k === 'p') shape = path(node.d)
  else {
    shape = new Path2D()
    if (node.k === 'e') shape.ellipse(node.cx, node.cy, node.rx, node.ry, 0, 0, Math.PI * 2)
    else shape.roundRect(node.x, node.y, node.rw, node.h, node.rx)
  }
  const alpha = ctx.globalAlpha
  if (node.o !== undefined) ctx.globalAlpha = alpha * node.o
  const fill = node.f ?? '#000'
  if (fill !== 'none') {
    ctx.fillStyle = fill
    ctx.fill(shape)
  }
  if (node.s && node.s !== 'none') {
    ctx.strokeStyle = node.s
    ctx.lineWidth = node.w ?? 1
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke(shape)
  }
  ctx.globalAlpha = alpha
}

function drawNodes(ctx: Ctx, nodes: readonly ArtNode[]) {
  for (const node of nodes) drawNode(ctx, node)
}

/** 带透明度画一组节点；透明度接近 0 时跳过 */
function withAlpha(ctx: Ctx, alpha: number, draw: () => void) {
  if (alpha <= 0.005) return
  ctx.save()
  ctx.globalAlpha *= Math.min(1, alpha)
  draw()
  ctx.restore()
}

/** 按大写字母高度设定字号：设计稿按字形高度给出文字大小，换算成当前字体的字号 */
function capFont(ctx: Ctx, family: string, weight: number, cap: number, sample = 'H') {
  ctx.font = `${weight} 100px ${family}`
  const ascent = ctx.measureText(sample).actualBoundingBoxAscent || 72
  const size = (cap / ascent) * 100
  ctx.font = `${weight} ${size}px ${family}`
  return size
}

/** 文字超过宽度时按比例缩小字号 */
function shrinkToWidth(
  ctx: Ctx,
  text: string,
  family: string,
  weight: number,
  size: number,
  width: number,
) {
  const measured = ctx.measureText(text).width
  if (measured <= width) return size
  const next = (size * width) / measured
  ctx.font = `${weight} ${next}px ${family}`
  return next
}

/** 气泡文字可用宽度（设计稿：241） */
export const BUBBLE_TEXT_WIDTH = 241
const BUBBLE_CAP = 46.6
const BUBBLE_MIN_CAP = 26

/**
 * 气泡文字排版：先按设计字号单行量宽，放不下时按词分两行，仍放不下时逐步缩小到最小字号。
 * 返回 null 表示最小字号也放不下，页面据此提示缩短。
 */
export function layoutBubbleText(ctx: Ctx, text: string): { lines: string[]; cap: number } | null {
  for (let cap = BUBBLE_CAP; cap >= BUBBLE_MIN_CAP; cap -= 2) {
    capFont(ctx, BODY_FONT, 700, cap)
    if (ctx.measureText(text).width <= BUBBLE_TEXT_WIDTH && cap >= 38) return { lines: [text], cap }
    const words = text.split(' ')
    for (let split = 1; split < words.length; split++) {
      const lines = [words.slice(0, split).join(' '), words.slice(split).join(' ')]
      if (lines.every((line) => ctx.measureText(line).width <= BUBBLE_TEXT_WIDTH))
        return { lines, cap: Math.min(cap, 34) }
    }
    if (ctx.measureText(text).width <= BUBBLE_TEXT_WIDTH) return { lines: [text], cap }
  }
  return null
}

function drawBubbleContent(ctx: Ctx, bubble: Bubble) {
  ctx.fillStyle = HUD.ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  if (bubble.kind === 'icon') {
    ctx.save()
    ctx.scale(0.92, 0.92)
    ctx.translate(-90, -98)
    drawNodes(ctx, ICON_ART[bubble.icon])
    ctx.restore()
  } else if (bubble.kind === 'initial') {
    capFont(ctx, DISPLAY_FONT, 400, 96)
    ctx.fillText(bubble.letter, 0, 48)
  } else {
    const layout = layoutBubbleText(ctx, bubble.text)
    if (!layout) return
    capFont(ctx, BODY_FONT, 700, layout.cap)
    const gap = layout.cap * 1.45
    const top = 1 + layout.cap / 2 - ((layout.lines.length - 1) * gap) / 2
    layout.lines.forEach((line, index) => {
      ctx.fillText(line, 0, top + index * gap, BUBBLE_TEXT_WIDTH)
    })
  }
}

/** 顶部：左侧档名，右侧深色胶囊里的百分比 */
function drawReadout(ctx: Ctx, level: string, percent: number) {
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillStyle = HUD.ink
  const size = capFont(ctx, DISPLAY_FONT, 400, 56.5)
  shrinkToWidth(ctx, level, DISPLAY_FONT, 400, size, 430)
  ctx.fillText(level, 48, 143.2)
  ctx.fillStyle = HUD.panel
  ctx.beginPath()
  ctx.roundRect(494, 62, 182, 106, 53)
  ctx.fill()
  ctx.fillStyle = HUD.cream
  ctx.textAlign = 'center'
  const pill = capFont(ctx, DISPLAY_FONT, 400, 40)
  shrinkToWidth(ctx, `${percent}%`, DISPLAY_FONT, 400, pill, 150)
  ctx.fillText(`${percent}%`, 585, 140)
}

const HEART =
  'M0 44 C-13 32 -55 8 -49 -19 C-45 -43 -17 -50 0 -27 C17 -50 45 -43 49 -19 C55 8 13 32 0 44Z'
const HEART_SHINE = 'M-39 -14 Q-36 -34 -20 -31 Q-32 -26 -32 -13Z'
const PULSE_LINE = 'M399 1030 h44 l14 -16 l22 43 l22 -68 l21 52 l16 -11 h68'

/** 底部心率面板：心形随心跳放大、BPM、心电线、带八档刻度的滑轨 */
function drawMeter(ctx: Ctx, progress: number, pulse: number, bpmLabel: string) {
  ctx.fillStyle = HUD.panel
  ctx.beginPath()
  ctx.roundRect(41, 968, 638, 208, 46)
  ctx.fill()
  ctx.save()
  ctx.translate(115, 1031)
  ctx.rotate(-8 * DEG)
  const scale = 0.6 * (1 + pulse * 0.2)
  ctx.scale(scale, scale)
  ctx.fillStyle = HUD.heart
  ctx.fill(path(HEART))
  ctx.strokeStyle = HUD.ink
  ctx.lineWidth = 6
  ctx.lineJoin = 'round'
  ctx.stroke(path(HEART))
  ctx.fillStyle = HUD.cream
  ctx.fill(path(HEART_SHINE))
  ctx.restore()
  ctx.fillStyle = HUD.bpm
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const size = capFont(ctx, BODY_FONT, 700, 30)
  shrinkToWidth(ctx, bpmLabel, BODY_FONT, 700, size, 215)
  ctx.fillText(bpmLabel, 170, 1044.75)
  ctx.strokeStyle = HUD.pulse
  ctx.lineWidth = 9
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke(path(PULSE_LINE))

  const left = 86
  const width = 548
  ctx.fillStyle = HUD.track
  ctx.beginPath()
  ctx.roundRect(left, 1101, width, 20, 10)
  ctx.fill()
  const filled = (width * progress) / 100
  if (filled > 0) {
    ctx.fillStyle = HUD.fill
    ctx.beginPath()
    ctx.roundRect(left, 1101, Math.max(20, filled), 20, 10)
    ctx.fill()
  }
  ctx.fillStyle = HUD.ink
  for (const node of NODES) {
    ctx.beginPath()
    ctx.ellipse(left + (width * node) / 100, 1111, 5, 5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const knob = left + filled
  ctx.beginPath()
  ctx.ellipse(knob, 1111, 31, 31, 0, 0, Math.PI * 2)
  ctx.fillStyle = HUD.cream
  ctx.fill()
  ctx.strokeStyle = HUD.ink
  ctx.lineWidth = 6
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(knob, 1111, 13, 13, 0, 0, Math.PI * 2)
  ctx.fillStyle = HUD.knobDot
  ctx.fill()
}

function drawWatermark(ctx: Ctx, text: string) {
  ctx.fillStyle = HUD.ink
  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  capFont(ctx, BODY_FONT, 600, 15.8, 'x')
  ctx.fillText(text, 672, 1238.3)
}

/** 装饰轻轻上下浮动；seconds 为 0（减少动态效果、成片首帧）时不动 */
function drawFloating(ctx: Ctx, nodes: readonly ArtNode[], seconds: number) {
  nodes.forEach((node, index) => {
    if (seconds === 0) {
      drawNode(ctx, node)
      return
    }
    ctx.save()
    ctx.translate(0, Math.sin(seconds * 2.2 + index * 1.7) * 6)
    drawNode(ctx, node)
    ctx.restore()
  })
}

const rgb = (color: readonly number[]) => `rgb(${color.map((part) => Math.round(part)).join(',')})`

/** 一只眼：眼白与上眼线（右眼镜像）、瞳孔（左右同向平移，随档变爱心）、眉毛；letter 写在瞳孔中心 */
function drawEye(
  ctx: Ctx,
  side: -1 | 1,
  key: CharacterKey | EyeKey,
  blink: number,
  eyes: boolean,
  letter: string,
) {
  ctx.save()
  ctx.translate(side * 84, 0)
  ctx.save()
  // 眨眼：眼白与瞳孔纵向压扁，眉毛不动
  if (blink > 0) ctx.scale(1, 1 - 0.9 * blink)
  ctx.save()
  ctx.scale(side, 1)
  drawNode(ctx, { ...FACE.lidStyle.lid, k: 'p', d: key.lid })
  drawNode(ctx, { ...FACE.lidStyle.upper, k: 'p', d: key.upper })
  drawNode(ctx, { ...FACE.lidStyle.lash, k: 'p', d: key.lash })
  ctx.restore()
  ctx.save()
  ctx.translate(key.irisX, key.irisY)
  ctx.scale(key.irisS, key.irisS)
  drawNode(ctx, { ...FACE.irisStyle, k: 'p', d: key.iris, f: rgb(key.irisFill) })
  withAlpha(ctx, key.innerO, () => drawNodes(ctx, eyes ? FACE.innerEyes : FACE.inner))
  withAlpha(ctx, key.shadeO, () => drawNodes(ctx, FACE.shade))
  if (letter) {
    ctx.fillStyle = HUD.cream
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const size = capFont(ctx, BODY_FONT, 800, 31.5)
    shrinkToWidth(ctx, letter, BODY_FONT, 800, size, 44)
    ctx.fillText(letter, 0, 13.8)
  }
  drawNodes(ctx, eyes ? FACE.highlightsEyes : FACE.highlights)
  ctx.restore()
  ctx.restore()
  ctx.save()
  ctx.scale(side, 1)
  drawNode(ctx, { ...FACE.browStyle, k: 'p', d: key.brow })
  ctx.restore()
  ctx.restore()
}

function drawBlush(ctx: Ctx, x: number, key: CharacterKey | EyeKey) {
  withAlpha(ctx, key.blushO, () => {
    for (const side of [-1, 1] as const) {
      ctx.save()
      ctx.translate(side * x, key.blushY)
      ctx.rotate(side * 5 * DEG)
      drawNodes(ctx, FACE.blush)
      ctx.restore()
    }
  })
}

function drawCharacterStage(ctx: Ctx, state: SceneState, labels: SceneLabels) {
  const key = interpolateKeys(KEYS, state.progress)
  const art = CHARACTER_ART[state.character]
  drawNodes(ctx, STAGE.backdrop)
  drawReadout(ctx, labels.level(levelAt(state.progress)).toUpperCase(), Math.round(state.progress))
  ctx.save()
  ctx.translate(331, 697)
  drawNodes(ctx, art.collar)
  ctx.save()
  ctx.translate(0, key.headY)
  ctx.rotate(key.headRot * DEG)
  drawNodes(ctx, art.base)
  drawNodes(ctx, art.details)
  drawBlush(ctx, 131, key)
  for (const side of [-1, 1] as const) drawEye(ctx, side, key, state.blink, false, '')
  drawNodes(ctx, art.nose)
  ctx.save()
  ctx.translate(0, 69)
  drawNode(ctx, { ...FACE.mouthStyle, k: 'p', d: key.mouth })
  withAlpha(ctx, key.tongueO, () => drawNode(ctx, { ...FACE.tongueStyle, k: 'p', d: key.tongue }))
  ctx.restore()
  withAlpha(ctx, key.sweatO, () => drawNodes(ctx, FACE.sweat))
  ctx.restore()
  ctx.restore()
  withAlpha(ctx, key.confettiO, () => drawFloating(ctx, STAGE.confetti, state.seconds))
  withAlpha(ctx, key.bigO, () => drawFloating(ctx, STAGE.bigEffects, state.seconds))
  withAlpha(ctx, key.angerO, () => drawNode(ctx, STAGE.anger))
  ctx.save()
  ctx.translate(485, 298)
  drawNodes(ctx, STAGE.bubble)
  if (state.bubble) drawBubbleContent(ctx, state.bubble)
  ctx.restore()
}

function drawEyesStage(ctx: Ctx, state: SceneState, labels: SceneLabels) {
  const key = interpolateKeys(EYE_KEYS, state.progress)
  drawNodes(ctx, EYES_STAGE.backdrop)
  drawReadout(ctx, labels.level(levelAt(state.progress)).toUpperCase(), Math.round(state.progress))
  drawNodes(ctx, EYES_STAGE.under)
  ctx.save()
  applyTransform(ctx, CLOSE_UP)
  drawBlush(ctx, EYES_BLUSH_X, key)
  for (const side of [-1, 1] as const) drawEye(ctx, side, key, state.blink, true, state.letter)
  withAlpha(ctx, key.tearO, () => drawNodes(ctx, FACE.tear))
  ctx.restore()
  drawNodes(ctx, EYES_STAGE.over)
  withAlpha(ctx, key.motifO, () => drawFloating(ctx, EYES_STAGE.motif, state.seconds))
  withAlpha(ctx, key.confettiO, () => drawFloating(ctx, EYES_STAGE.confetti, state.seconds))
  withAlpha(ctx, key.bigO, () => drawFloating(ctx, EYES_STAGE.bigEffects, state.seconds))
  withAlpha(ctx, key.angerO, () => drawNode(ctx, EYES_STAGE.anger))
}

/** 画一帧。ctx 的坐标需已缩放到 720×1280 的逻辑尺寸 */
export function drawScene(ctx: Ctx, state: SceneState, labels: SceneLabels) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT)
  ctx.clip()
  if (state.mode === 'eyes') drawEyesStage(ctx, state, labels)
  else drawCharacterStage(ctx, state, labels)
  drawMeter(ctx, state.progress, state.pulse, labels.bpm(bpmAt(state.progress)))
  drawWatermark(ctx, labels.watermark)
  ctx.restore()
}
