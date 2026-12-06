import { CREDIT_PACKS } from '@memewhirl/billing'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { newId } from '@memewhirl/shared'
import catalogSetup from './catalog-setup.ts'
import { fixtureDb } from './fixtures.ts'
import { deactivateSmokeCatalog } from './smoke-setup.ts'

// 截图套件需要三个有报价的积分包。给缺少在售价格的档位建立独立夹具，保留原商品与价格的上下架状态。
export default async function touchTargetsSetup() {
  await catalogSetup()
  await deactivateSmokeCatalog(readLocalEnv('DATABASE_URL') as string)
  const sql = fixtureDb()
  try {
    const fixtureIds = await sql.begin(async (tx) => {
      const ids: string[] = []
      for (const pack of CREDIT_PACKS) {
        const [listed] = await tx`select p.id from plan p join plan_price pp on pp.plan_id = p.id
          where p.key = ${pack.key} and p.active and pp.active limit 1`
        if (listed) continue
        const id = newId()
        await tx`insert into plan (id, key, name, type, credits, credit_expiry_days, features, sort)
          values (${id}, ${`touch-${id}`}, ${pack.name}, 'credit_pack', ${pack.credits},
                  ${pack.creditExpiryDays}, ${tx.json({ ...pack.features })}, ${pack.sort})`
        const [price] = pack.prices
        if (!price) throw new Error(`Missing default price for ${pack.key}`)
        await tx`insert into plan_price (id, plan_id, provider, provider_price_id, amount, currency)
          values (${newId()}, ${id}, 'stripe', ${`unsynced:touch:${id}`}, ${price.amount}, 'USD')`
        ids.push(id)
      }
      return ids
    })
    return async () => {
      if (!fixtureIds.length) return
      const cleanup = fixtureDb()
      try {
        await cleanup.begin(async (tx) => {
          await tx`delete from plan_price where plan_id in ${tx(fixtureIds)}`
          await tx`delete from plan where id in ${tx(fixtureIds)}`
        })
      } finally {
        await cleanup.end()
      }
    }
  } finally {
    await sql.end()
  }
}
