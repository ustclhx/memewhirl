import { normalizeKey, submitIndexNow } from '../../production/submit-indexnow.mjs'
import { indexingClosedResult } from '../lib/indexing.mjs'
import { notApplicable, STATUS } from '../lib/steps.mjs'

/**
 * add-growth-autoprovision 任务 4.5（design 决策 9）：新站上线当天手动补一次 IndexNow 提交。
 * 复用 scripts/production/submit-indexnow.mjs 的 submitIndexNow，对每个生产访问域名执行一次。
 * INDEXNOW_KEY 只从环境变量读取（不新增钥匙串条目），未设置时「不适用」；计划模式只列出将提交的站点。
 * 同一批地址同时提交给 IndexNow 公共端点与必应；提交失败只告警（结果仍为 done，summary 写告警），与生产发布流水线的现有行为一致。
 */
export const indexnowStep = {
  id: 'indexnow',
  label: 'IndexNow 提交',
  scope: 'production',
  async run(ctx) {
    // 与提交函数同一规则：去掉首尾空白，纯空白视为未设置
    const key = normalizeKey(ctx.env.INDEXNOW_KEY)
    if (!key) return notApplicable('未设置环境变量 INDEXNOW_KEY')
    ctx.redact.add(key)
    const hosts = ctx.targets.environments.production?.hosts ?? []
    if (hosts.length === 0) return notApplicable('没有生产访问域名')
    // 生产未开放收录时即使已有密钥也不推送（submitIndexNow 自身也会再查一次）
    const closed = await indexingClosedResult(ctx, hosts)
    if (closed) return closed
    const sites = hosts.map((host) => `https://${host}`)
    if (!ctx.options.apply)
      return {
        status: STATUS.planned,
        summary: `将提交 ${sites.length} 个站点的站点地图地址`,
        actions: sites.map((site) => `向 IndexNow 提交 ${site} 站点地图中的地址`),
      }
    const submit = ctx.submitIndexNow ?? submitIndexNow
    const outcomes = []
    for (const site of sites) {
      const lines = []
      const result = await submit({
        baseUrl: site,
        key,
        fetchImpl: ctx.fetch,
        write: (line) => lines.push(line),
      })
      // 同时提交 IndexNow 与必应：有一个端点收下即为已提交，摘要列出逐端点状态码，另一个失败时加「告警」
      const codes = endpointCodes(result.endpoints)
      outcomes.push(
        result.status === 'submitted'
          ? `${site} 已提交 ${result.count} 个地址（${result.partial ? '告警：' : ''}${codes}）`
          : `告警：${site} 提交失败（${codes || lines.map((line) => line.replace(/^warning: indexnow failed: /, '')).join('；') || result.status}）`,
      )
    }
    return {
      status: STATUS.done,
      summary: ctx.redact.apply(outcomes.join('；')),
      actions: outcomes.map((line) => ctx.redact.apply(line)),
    }
  },
}

/** 逐端点状态码，如 `api.indexnow.org 200、www.bing.com 202`；没等到回复记为「无回复」 */
const endpointCodes = (endpoints = []) =>
  endpoints.map(({ endpoint, status }) => `${endpoint} ${status ?? '无回复'}`).join('、')
