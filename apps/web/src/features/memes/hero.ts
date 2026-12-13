import { memes } from './config.ts'
import type { MemePublic } from './types.ts'

/** 首页首屏按主卡、小卡排序，渲染和预加载共用。 */
export function homeHeroMemes() {
  return memes.slice(0, 2)
}

export function posterPreloads(items: readonly MemePublic[]) {
  return items.map(({ example }, index) => ({
    rel: 'preload',
    as: 'image',
    href: example.poster,
    ...(index === 0 ? { fetchPriority: 'high' as const } : {}),
  }))
}
