/**
 * 「Pick a meme」卡片的版式按卡片数决定（视觉规格第 5 节）：两张时桌面两列、图片 16:9；
 * 三张桌面三列、图片 4:3；四张平板两列、宽桌面（1280 起）一行四列，不留单独一张的空行；
 * 五张及以上桌面三列；手机永远一列。加梗只改配置，版式随数量自动切换。
 * 类名写完整字面量，Tailwind 才能生成（不能动态拼接）。
 */
export interface MemeGridLayout {
  readonly columns: 1 | 2 | 3 | 4
  readonly gridClass: string
  readonly imageClass: string
}

export function memeGridLayout(count: number): MemeGridLayout {
  // 只有一张（如落地页「More memes」）时桌面也按两列排，卡片宽同首页两列的一张、靠左，不拉满整行
  if (count <= 1)
    return { columns: 1, gridClass: 'grid-cols-1 md:grid-cols-2', imageClass: 'aspect-video' }
  if (count === 2)
    return { columns: 2, gridClass: 'grid-cols-1 md:grid-cols-2', imageClass: 'aspect-video' }
  if (count === 4)
    return {
      columns: 4,
      gridClass: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4',
      imageClass: 'aspect-4/3',
    }
  return { columns: 3, gridClass: 'grid-cols-1 md:grid-cols-3', imageClass: 'aspect-4/3' }
}

/**
 * 生成页的梗选项：两个或三个放一行；四个排成两行两列（表单在手机上约 320 宽，一行四个放不下梗名）；
 * 五个及以上手机每行两个（一行三个时「Fashion Show」会折行）、更宽每行三个。
 */
export function memePickerClass(count: number): string {
  if (count === 4) return 'grid-cols-2'
  if (count >= 5) return 'grid-cols-2 sm:grid-cols-3'
  return count === 3 ? 'grid-cols-3' : count === 2 ? 'grid-cols-2' : 'grid-cols-1'
}

/** 梗落地页地址 */
export function memePath(slug: string): string {
  return `/${slug}`
}

/** 梗入口地址：落地页，或宿主落地页里预置动作区块的锚点 */
export function memePageHref(page: { readonly slug: string; readonly hash?: string }): string {
  return page.hash ? `/${page.slug}#${page.hash}` : `/${page.slug}`
}

/** 生成页地址，保留所选梗和正在查看的任务。 */
export function createPath(memeId?: string, taskId?: string): string {
  const params = new URLSearchParams()
  if (memeId) params.set('meme', memeId)
  if (taskId) params.set('task', taskId)
  return params.size ? `/create?${params}` : '/create'
}
