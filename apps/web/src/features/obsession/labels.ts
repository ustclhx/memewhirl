import { m } from '../../paraglide/messages.js'
import type { CharacterId, IconId } from './art.ts'
import type { SceneLabels } from './scene.ts'
import type { LevelId } from './timeline.ts'

// 画进画面与控件上的文字，全部取消息键

export const levelNames: Readonly<Record<LevelId, () => string>> = {
  disgust: m.obsession_level_disgust,
  neutral: m.obsession_level_neutral,
  okay: m.obsession_level_okay,
  like: m.obsession_level_like,
  love: m.obsession_level_love,
  lovesick: m.obsession_level_lovesick,
  obsessed: m.obsession_level_obsessed,
  really_obsessed: m.obsession_level_really_obsessed,
}

export const iconNames: Readonly<Record<IconId, () => string>> = {
  berry: m.obsession_icon_strawberry,
  bot: m.obsession_icon_robot,
  cat: m.obsession_icon_cat,
  star: m.obsession_icon_star,
}

export const characterNames: Readonly<Record<CharacterId, () => string>> = {
  pip: m.obsession_character_pip,
  rue: m.obsession_character_rue,
  sol: m.obsession_character_sol,
  bean: m.obsession_character_bean,
}

/** 成片右下角的小号水印：站点域名，不是界面文案 */
export const WATERMARK = 'memewhirl.com'

export function sceneLabels(): SceneLabels {
  return {
    level: (id) => levelNames[id](),
    bpm: (value) => m.obsession_bpm_value({ bpm: value }),
    watermark: WATERMARK,
  }
}
