import { grantSignupBonus } from '@memewhirl/billing'
import { memeNetworkHash } from '@memewhirl/shared/meme-network'
import { createServerFn } from '@tanstack/react-start'
import { withCredits } from '../../server/feature-gates.ts'
import { withSession } from '../../server/middleware.ts'
import { getWebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'

/** Identity and verification are resolved from the database, never from browser input. */
export const claimSignupBonus = createServerFn({ method: 'POST' })
  .middleware([withCredits, withSession])
  .handler(async ({ context }) => {
    const { requestMeta, config } = getWebRuntime()
    return grantSignupBonus({
      db: context.db,
      userId: context.user.id,
      config: templateConfig.billing,
      networkHash: await memeNetworkHash(requestMeta.clientIp, config.BETTER_AUTH_SECRET),
    })
  })
