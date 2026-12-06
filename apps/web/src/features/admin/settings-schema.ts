import { projectSettings, templateSettings } from '@memewhirl/db'
import { z } from 'zod'

export const runtimeSettingsInput = z.object({
  freeGenerationEnabled: projectSettings['meme.freeGenerationEnabled'].schema,
  freeLaneRule: projectSettings['meme.freeLaneRule'].schema,
  freeConcurrency: projectSettings['meme.freeConcurrency'].schema,
  freeDailySiteLimit: projectSettings['meme.freeDailySiteLimit'].schema,
  freeDailyNetworkLimit: projectSettings['meme.freeDailyNetworkLimit'].schema,
  signupBonusOverride: projectSettings['meme.signupBonusOverride'].schema,
  signupBonusPerNetwork: projectSettings['meme.signupBonusPerNetwork'].schema,
  signupEnabled: templateSettings['auth.signupEnabled'].schema,
  dailyAmount: templateSettings['credits.dailyAmount'].schema,
  dailyMaxDaysPerMonth: templateSettings['credits.dailyMaxDaysPerMonth'].schema,
  dailyExpiryDays: templateSettings['credits.dailyExpiryDays'].schema,
  dailyRequireVerifiedEmail: templateSettings['credits.dailyRequireVerifiedEmail'].schema,
  announcement: templateSettings['site.announcement'].schema,
  signupBonusDomainBlacklist: templateSettings['billing.signupBonusDomainBlacklist'].schema,
  freeFailures: templateSettings['ai.freeFailures'].schema,
})

export type RuntimeSettingsInput = z.infer<typeof runtimeSettingsInput>
