/**
 * 「Pick a meme」卡片的版式按卡片数决定（视觉规格第 5 节）：两张时桌面两列、图片 16:9；
 * 三张及以上桌面三列、图片 4:3；手机永远一列。加梗只改配置，版式随数量自动切换。
 * 类名写完整字面量，Tailwind 才能生成（不能动态拼接）。
 */
export interface MemeGridLayout {
  readonly columns: 1 | 2 | 3
  readonly gridClass: string
  readonly imageClass: string
}

export function memeGridLayout(count: number): MemeGridLayout {
  // 只有一张（如落地页「More memes」）时桌面也按两列排，卡片宽同首页两列的一张、靠左，不拉满整行
  if (count <= 1)
    return { columns: 1, gridClass: 'grid-cols-1 md:grid-cols-2', imageClass: 'aspect-video' }
  if (count === 2)
    return { columns: 2, gridClass: 'grid-cols-1 md:grid-cols-2', imageClass: 'aspect-video' }
  return { columns: 3, gridClass: 'grid-cols-1 md:grid-cols-3', imageClass: 'aspect-4/3' }
}

/** 生成页的梗选项等分宽度：两个或三个都放一行 */
export function memePickerClass(count: number): string {
  return count >= 3 ? 'grid-cols-3' : count === 2 ? 'grid-cols-2' : 'grid-cols-1'
}

/** 梗落地页地址 */
export function memePath(slug: string): string {
  return `/${slug}`
}

/** 生成页地址，保留所选梗和正在查看的任务。 */
export function createPath(memeId?: string, taskId?: string): string {
  const params = new URLSearchParams()
  if (memeId) params.set('meme', memeId)
  if (taskId) params.set('task', taskId)
  return params.size ? `/create?${params}` : '/create'
}
