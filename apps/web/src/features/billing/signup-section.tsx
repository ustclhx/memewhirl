import { Button } from '@memewhirl/ui'
import { useEffect, useState } from 'react'
import { m } from '../../paraglide/messages.js'
import { accountAuthClient } from '../auth/auth-client.ts'
import { sessionEndMessage } from '../auth/session-end.ts'
import { useMountedRef } from '../auth/use-mounted.ts'
import { usePageLocale } from '../i18n/page-locale.ts'
import { knownErrorMessage } from '../settings/copy.ts'
import { claimSignupBonus } from './signup.functions.ts'

export function SignupBonusSection({
  userId,
  verified,
  email,
  credits,
}: {
  /** 页面加载时的用户：另一标签页换了账号时服务端拒绝（@memewhirl/auth/account-user） */
  userId: string
  email: string
  verified: boolean
  credits: number
}) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pageLocale = usePageLocale()
  const mounted = useMountedRef()
  if (credits <= 0) return null
  async function claim() {
    setBusy(true)
    setMessage('')
    try {
      if (!verified) {
        const result = await accountAuthClient(userId).sendVerificationEmail({
          email,
          callbackURL: '/account',
        })
        if (!mounted.current) return
        if (result.error)
          return setMessage(
            knownErrorMessage(result.error.code, pageLocale) ??
              m.auth_could_not_send_verification_email_please_try_again(),
          )
        setMessage(m.account_verification_sent())
      } else {
        const result = await claimSignupBonus({ data: { accountUserId: userId } })
        if (!mounted.current) return
        if (result.status === 'skipped') return
        if (result.status === 'account_switched')
          return setMessage(knownErrorMessage(result.code, pageLocale) ?? '')
        setMessage(
          result.status === 'granted'
            ? m.billing_signup_granted({ credits: result.credits })
            : result.status === 'already_claimed'
              ? m.billing_signup_claimed()
              : result.status === 'blacklisted'
                ? m.billing_signup_domain_ineligible()
                : result.status === 'unverified'
                  ? m.billing_signup_verify_first()
                  : m.billing_signup_unavailable(),
        )
      }
    } catch (error) {
      if (!mounted.current) return
      setMessage(
        sessionEndMessage(error, pageLocale) ??
          (verified
            ? m.billing_signup_claim_failed()
            : m.auth_could_not_send_verification_email_please_try_again()),
      )
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <section data-testid="signup-credits" className="rounded-xl border p-6">
      <h2 className="font-semibold">{m.billing_signup_title()}</h2>
      <p>
        {verified
          ? m.billing_signup_verified_desc()
          : m.billing_signup_unverified_desc({ credits })}
      </p>
      <Button type="button" disabled={!ready || busy} onClick={() => void claim()}>
        {verified
          ? busy
            ? m.billing_signup_claiming()
            : m.billing_signup_claim()
          : busy
            ? m.auth_sending()
            : m.billing_signup_send_link()}
      </Button>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
