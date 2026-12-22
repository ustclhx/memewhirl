// 画面数据（art-data.ts）的类型：SVG 的组、路径、椭圆、圆角矩形，足够表达设计稿用到的全部元素

interface Paint {
  /** 填充，'none' 不填 */
  f?: string
  /** 描边 */
  s?: string
  /** 描边宽 */
  w?: number
  /** 不透明度 */
  o?: number
}

export type ArtNode =
  | { k: 'g'; tf?: number[]; o?: number; c: ArtNode[] }
  | ({ k: 'p'; d: string } & Paint)
  | ({ k: 'e'; cx: number; cy: number; rx: number; ry: number } & Paint)
  | ({ k: 'r'; x: number; y: number; rw: number; h: number; rx: number } & Paint)

export type CharacterArtId = 'pip' | 'rue' | 'sol' | 'bean'
export type IconArtId = 'berry' | 'bot' | 'cat' | 'star'

/** 各档共用的眼部局部路径：相邻两档命令与点序一致，按坐标插值 */
interface EyePaths {
  lid: string
  upper: string
  lash: string
  iris: string
  brow: string
}

interface EyePose {
  irisX: number
  irisY: number
  irisS: number
  irisFill: number[]
  innerO: number
  shadeO: number
  blushO: number
  blushY: number
  confettiO: number
  bigO: number
  angerO: number
}

export interface CharacterKey extends EyePose, EyePaths {
  headY: number
  headRot: number
  tongueO: number
  sweatO: number
  mouth: string
  tongue: string
}

export interface EyeKey extends EyePose, EyePaths {
  tearO: number
  motifO: number
}
