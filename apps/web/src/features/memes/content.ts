import type { GuideItem } from './guides.ts'
import type { MemeId } from './types.ts'

/** 单独加载的落地页长文，只含本梗自己的文字；共用标题与问答由 memeGuide、memeFaq 补上 */
export interface MemeContent {
  readonly howTo: {
    readonly title: string
    /** 打开、上传、确认、生成四步的说明 */
    readonly steps: readonly [string, string, string, string]
  }
  readonly about: readonly string[]
  readonly tips: { readonly good: readonly string[]; readonly avoid: readonly string[] }
  readonly fixes: readonly GuideItem[]
  readonly ideas: { readonly title: string; readonly items: readonly GuideItem[] }
  /** 最后一条是「与谁无关」的声明，拦截问答插在它前面 */
  readonly faq: readonly { readonly q: string; readonly a: string }[]
}

// 落地页共用一个脚本分包，写进 guides.ts / faq.ts 的长文每个梗页都会下载；放在这里的只在自己的页面加载。
// 由路由 loader 在构建期预渲染时取好，文字随 HTML 送出。
const loaders: Readonly<Record<MemeId, () => Promise<MemeContent>>> = {
  'fashion-show': async () => (await import('./fashion-show.content.ts')).fashionShowContent(),
}

export async function loadMemeContent(id: MemeId): Promise<MemeContent | undefined> {
  return Object.hasOwn(loaders, id) ? loaders[id]?.() : undefined
}
