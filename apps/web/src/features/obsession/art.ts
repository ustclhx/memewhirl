import type { CharacterArtId, IconArtId } from './art-types.ts'

// 可选项与画面上固定的配色（openspec add-obsession-animation design D1）。造型路径在 art-data.ts（由设计稿转换）。
// 颜色是作品配色：成片不随站点深浅色变化。

export const CHARACTER_IDS = [
  'pip',
  'rue',
  'sol',
  'bean',
] as const satisfies readonly CharacterArtId[]
export type CharacterId = (typeof CHARACTER_IDS)[number]

/** 气泡图标白名单：只有设计师供图的四个 */
export const ICON_IDS = ['berry', 'bot', 'cat', 'star'] as const satisfies readonly IconArtId[]
export type IconId = (typeof ICON_IDS)[number]

/** 顶部档名与百分比、底部心率面板、水印 */
export const HUD = {
  ink: '#24152e',
  cream: '#fffbef',
  panel: '#24152e',
  track: '#75637c',
  fill: '#ffdf58',
  knobDot: '#ff3865',
  heart: '#ff3865',
  pulse: '#77ead3',
  bpm: '#ffffff',
}
