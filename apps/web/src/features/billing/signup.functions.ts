import { ACCOUNT_SWITCHED } from '@memewhirl/auth'
import { grantSignupBonus } from '@memewhirl/billing'
import { memeNetworkHash } from '@memewhirl/shared/meme-network'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { accountSwitched } from '../../server/account-user.ts'
import { withCredits } from '../../server/feature-gates.ts'
import { withSession } from '../../server/middleware.ts'
import { getWebRuntime } from '../../server/runtime.ts'
import { templateConfig } from '../../server/template-config.ts'

/**
 * Identity and verification are resolved from the database, never from browser input.
 * accountUserId 只用来核对：页面加载时的用户与当前会话不一致（另一标签页换了账号）时不发放（@memewhirl/auth/account-user）。
 */
export const claimSignupBonus = createServerFn({ method: 'POST' })
  .middleware([withCredits, withSession])
  .validator(z.object({ accountUserId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    if (accountSwitched(context.user.id, data.accountUserId))
      return { status: 'account_switched' as const, code: ACCOUNT_SWITCHED }
    const { requestMeta, config } = getWebRuntime()
    return grantSignupBonus({
      db: context.db,
      userId: context.user.id,
      config: templateConfig.billing,
      networkHash: await memeNetworkHash(requestMeta.clientIp, config.BETTER_AUTH_SECRET),
    })
  })
