import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { KLING_COST_PATH } from '../seo.ts'

// 单独成模块：首页只引用这一行链接，不把费率与计算器带进首页包；链接不主动预取本页代码

/** 首页说明末尾的一句入口 */
export function KlingCostHomeLink() {
  return (
    <p className="text-body">
      <Link
        to={KLING_COST_PATH}
        preload={false}
        className="font-semibold underline underline-offset-4 hover:text-muted-foreground"
      >
        {m.kling_cost_home_link()}
      </Link>
    </p>
  )
}
