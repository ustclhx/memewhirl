import { isCheckoutPriceAvailable, isCreditPackOffer } from '@memewhirl/billing'
import { type Database, plan, planPrice } from '@memewhirl/db'
import { and, asc, desc, eq } from 'drizzle-orm'

/** 业务库或定价目录的只读事务（pricing-read.ts）都可以传入：只用 select。 */
export async function readCreditPackCatalog(
  db: Pick<Database, 'select'>,
  simulated: (provider: string) => boolean,
) {
  const rows = await db
    .select({
      pack: {
        id: plan.id,
        key: plan.key,
        name: plan.name,
        type: plan.type,
        credits: plan.credits,
        creditExpiryDays: plan.creditExpiryDays,
        features: plan.features,
      },
      price: planPrice,
    })
    .from(plan)
    .innerJoin(planPrice, eq(planPrice.planId, plan.id))
    .where(and(eq(plan.active, true), eq(plan.type, 'credit_pack'), eq(planPrice.active, true)))
    .orderBy(asc(plan.sort), desc(planPrice.createdAt), desc(planPrice.id))
  const offers = rows.filter(({ pack, price }) => isCreditPackOffer(pack, price))
  return {
    plans: [...new Map(offers.map(({ pack }) => [pack.id, pack])).values()],
    prices: offers.map(({ pack, price: { providerPriceId, createdAt, updatedAt, ...price } }) => ({
      ...price,
      available: isCheckoutPriceAvailable(
        { ...price, providerPriceId },
        pack.type,
        simulated(price.provider),
      ),
    })),
  }
}
