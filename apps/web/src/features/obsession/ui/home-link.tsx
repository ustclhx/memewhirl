import { Link } from '@tanstack/react-router'
import { m } from '../../../paraglide/messages.js'
import { OBSESSION_PATH } from '../seo.ts'

// 单独成模块：首页只引用这一行链接，不把滑块器带进首页包；链接不主动预取本页代码

/** 首页正文里的一句入口 */
export function ObsessionHomeLink() {
  return (
    <p className="text-body">
      <Link
        to={OBSESSION_PATH}
        preload={false}
        className="font-semibold underline underline-offset-4 hover:text-muted-foreground"
      >
        {m.obsession_home_link()}
      </Link>
    </p>
  )
}
