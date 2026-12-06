import { liveIndexingOpen } from '../../production/submit-indexnow.mjs'
import { STATUS } from './steps.mjs'

/**
 * 生产整站收录开关（apps/web/src/features/seo/indexing.ts）关闭时，robots.txt 为 `Disallow: /` 且不列站点地图。
 * GSC、Bing 与 IndexNow 只在线上 robots.txt 已开放（列出本域名站点地图、没有全站禁抓）后才登记和提交；
 * 判断与发布流程的 IndexNow 提交共用 liveIndexingOpen。关闭期间记为不适用（不计入退出码），开放收录后重跑。
 */
export async function indexingClosedResult(ctx, hosts) {
  const closed = []
  for (const host of hosts)
    if (!(await liveIndexingOpen({ baseUrl: `https://${host}`, fetchImpl: ctx.fetch })))
      closed.push(host)
  if (closed.length === 0) return null
  return {
    status: STATUS.na,
    summary: `生产未开放收录（${closed.join('、')} 的 robots.txt 禁止全站抓取或读取失败），不登记、不提交；开放收录后重跑`,
  }
}
