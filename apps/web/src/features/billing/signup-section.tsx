import { Button } from '@memewhirl/ui'
import { useEffect, useState } from 'react'
import { m } from '../../paraglide/messages.js'
import { authClient } from '../auth/auth-client.ts'
import { claimSignupBonus } from './signup.functions.ts'

export function SignupBonusSection({
  verified,
  email,
  credits,
}: {
  email: string
  verified: boolean
  credits: number
}) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  if (credits <= 0) return null
  async function claim() {
    setBusy(true)
    setMessage('')
    try {
      if (!verified) {
        const result = await authClient().sendVerificationEmail({ email, callbackURL: '/account' })
        setMessage(
          result.error
            ? m.auth_could_not_send_verification_email_please_try_again()
            : m.account_verification_sent(),
        )
      } else {
        const result = await claimSignupBonus()
        if (result.status === 'skipped') return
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
    } catch {
      setMessage(
        verified
          ? m.billing_signup_claim_failed()
          : m.auth_could_not_send_verification_email_please_try_again(),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded-xl border p-6">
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
