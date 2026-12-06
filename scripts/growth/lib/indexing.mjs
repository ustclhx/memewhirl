import { STATUS } from './steps.mjs'

/**
 * 生产整站收录开关（apps/web/src/features/seo/indexing.ts）关闭时，robots.txt 为 `Disallow: /` 且不列站点地图。
 * GSC 和 Bing 只在线上 robots.txt 已开放（列出本域名站点地图、没有全站禁抓）后才登记和提交站点地图；
 * 关闭期间记为不适用（不计入退出码），首次部署后的增长接入只接统计，开放收录后重跑这两步。
 */
export async function indexingOpen(fetch, host) {
  try {
    const response = await fetch(`https://${host}/robots.txt`, { redirect: 'error' })
    if (!response.ok) return false
    const text = await response.text()
    const lines = text.split(/\r?\n/).map((line) => line.trim().toLowerCase())
    return !lines.includes('disallow: /') && lines.includes(`sitemap: https://${host}/sitemap.xml`)
  } catch {
    return false
  }
}

/** 有访问域名未开放收录时返回不适用结果，否则返回 null 继续执行 */
export async function indexingClosedResult(ctx, hosts) {
  const closed = []
  for (const host of hosts) if (!(await indexingOpen(ctx.fetch, host))) closed.push(host)
  if (closed.length === 0) return null
  return {
    status: STATUS.na,
    summary: `生产未开放收录（${closed.join('、')} 的 robots.txt 禁止全站抓取或读取失败），不登记、不提交站点地图；开放收录后重跑`,
  }
}
