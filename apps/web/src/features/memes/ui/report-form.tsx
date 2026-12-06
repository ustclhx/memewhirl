import { Button, Checkbox, Input, Label, RadioGroup, RadioItem, Textarea } from '@memewhirl/ui'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { m } from '../../../paraglide/messages.js'
import { useTurnstile } from '../../auth/turnstile.tsx'
import { getReportFormOptions } from '../report.functions.ts'
import {
  ABUSE_EMAIL,
  REPORT_CATEGORIES,
  type ReportCategory,
  type ReportDraft,
  type ReportErrors,
  reportBody,
  validateReport,
} from '../report.ts'

const categoryLabel: Record<ReportCategory, () => string> = {
  copyright: m.memes_report_type_copyright,
  likeness: m.memes_report_type_likeness,
  adult_or_minor: m.memes_report_type_adult_or_minor,
  humiliating: m.memes_report_type_humiliating,
  other: m.memes_report_type_other,
}

const empty: ReportDraft = {
  category: '',
  targetUrl: '',
  description: '',
  contactEmail: '',
  declaration: false,
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-body text-destructive">
      {children}
    </p>
  )
}

/** 版权与肖像投诉表单（spec「投诉与下架工单」）：不用登录；提交前过人机验证，接口按网络限流 */
export function ReportForm() {
  const ids = useId()
  const [siteKey, setSiteKey] = useState<string | null | undefined>(undefined)
  const [draft, setDraft] = useState<ReportDraft>(empty)
  const [errors, setErrors] = useState<ReportErrors>({})
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const turnstile = useTurnstile(siteKey ?? null, 'takedown_report')
  useEffect(() => {
    getReportFormOptions()
      .then((options) => setSiteKey(options.siteKey))
      .catch(() => setSiteKey(null))
  }, [])
  const set = <K extends keyof ReportDraft>(key: K, value: ReportDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  async function submit() {
    const found = validateReport(draft)
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return
    if (!turnstile.ready) {
      setFailure(m.memes_report_error_verify())
      return
    }
    setSending(true)
    try {
      const response = await fetch('/api/reports/takedown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...turnstile.headers() },
        body: JSON.stringify(reportBody(draft)),
      })
      if (response.ok) {
        setDone(true)
        setDraft(empty)
        return
      }
      const body = (await response.json().catch(() => null)) as {
        error?: { code?: string }
      } | null
      const code = body?.error?.code
      setFailure(
        code === 'TURNSTILE_FAILED'
          ? m.memes_report_error_verify()
          : response.status === 429
            ? m.memes_report_error_rate({ email: ABUSE_EMAIL })
            : m.memes_report_error_send({ email: ABUSE_EMAIL }),
      )
    } catch {
      setFailure(m.memes_report_error_send({ email: ABUSE_EMAIL }))
    } finally {
      turnstile.reset()
      setSending(false)
    }
  }

  if (done)
    return (
      <div role="status" className="grid gap-4 rounded-lg border bg-card p-4 md:p-6">
        <h2 className="font-bold text-heading">{m.memes_report_done_title()}</h2>
        <ul className="grid list-disc gap-2 ps-6 text-body text-muted-foreground">
          <li>{m.memes_report_safety_policy()}</li>
          <li>{m.memes_report_rights_policy()}</li>
          <li>{m.memes_report_repeat_policy()}</li>
        </ul>
        <p className="text-body text-muted-foreground">{m.memes_report_email_outcome()}</p>
        <p className="text-body text-muted-foreground">
          {m.memes_report_abuse({ email: ABUSE_EMAIL })}
        </p>
        <div>
          <Button variant="outline" className="rounded-full" onClick={() => setDone(false)}>
            {m.memes_report_another()}
          </Button>
        </div>
      </div>
    )

  return (
    <form
      noValidate
      aria-label={m.memes_report_title()}
      className="grid gap-6 rounded-lg border bg-card p-4 md:p-6"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="grid gap-1.5">
        <p id={`${ids}-type`} className="font-bold text-body">
          {m.memes_report_type()}
        </p>
        <RadioGroup
          aria-labelledby={`${ids}-type`}
          aria-describedby={errors.category ? `${ids}-type-error` : undefined}
          className="w-full"
          value={draft.category}
          onValueChange={(value) => set('category', value as ReportCategory)}
        >
          {REPORT_CATEGORIES.map((category, index) => (
            <RadioItem
              key={category}
              index={index}
              value={category}
              label={categoryLabel[category]()}
            />
          ))}
        </RadioGroup>
        {errors.category && (
          <FieldError id={`${ids}-type-error`}>{m.memes_report_error_type()}</FieldError>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-url`}>{m.memes_report_url()}</Label>
        <Input
          id={`${ids}-url`}
          type="url"
          inputMode="url"
          value={draft.targetUrl}
          aria-invalid={errors.targetUrl || errors.target ? true : undefined}
          aria-describedby={`${ids}-url-hint`}
          onChange={(event) => set('targetUrl', event.currentTarget.value)}
        />
        <p id={`${ids}-url-hint`} className="text-caption text-muted-foreground">
          {m.memes_report_url_hint()}
        </p>
        {errors.targetUrl && (
          <FieldError id={`${ids}-url-error`}>{m.memes_report_error_link()}</FieldError>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-details`}>{m.memes_report_description()}</Label>
        <Textarea
          id={`${ids}-details`}
          rows={5}
          maxLength={4000}
          value={draft.description}
          aria-invalid={errors.target ? true : undefined}
          aria-describedby={`${ids}-details-hint`}
          onChange={(event) => set('description', event.currentTarget.value)}
        />
        <p id={`${ids}-details-hint`} className="text-caption text-muted-foreground">
          {m.memes_report_description_hint()}
        </p>
        {errors.target && (
          <FieldError id={`${ids}-target-error`}>{m.memes_report_error_target()}</FieldError>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${ids}-email`}>{m.memes_report_email()}</Label>
        <Input
          id={`${ids}-email`}
          type="email"
          autoComplete="email"
          value={draft.contactEmail}
          aria-invalid={errors.contactEmail ? true : undefined}
          aria-describedby={`${ids}-email-hint`}
          onChange={(event) => set('contactEmail', event.currentTarget.value)}
        />
        <p id={`${ids}-email-hint`} className="text-caption text-muted-foreground">
          {m.memes_report_email_hint()}
        </p>
        {errors.contactEmail && (
          <FieldError id={`${ids}-email-error`}>{m.memes_report_error_email()}</FieldError>
        )}
      </div>

      <div className="grid gap-1.5">
        <Label
          htmlFor={`${ids}-declaration`}
          className="min-h-11 font-normal text-body leading-normal"
        >
          <Checkbox
            id={`${ids}-declaration`}
            checked={draft.declaration}
            onCheckedChange={(checked) => set('declaration', checked)}
          />
          {m.memes_report_declaration()}
        </Label>
        {errors.declaration && (
          <FieldError id={`${ids}-declaration-error`}>
            {m.memes_report_error_declaration()}
          </FieldError>
        )}
      </div>

      {turnstile.widget}

      <div className="grid gap-2">
        <Button
          type="submit"
          size="lg"
          className="h-12 rounded-full font-bold pointer-coarse:h-12 sm:w-fit sm:px-8"
          loading={sending}
          disabled={sending || !siteKey}
        >
          {m.memes_report_submit()}
        </Button>
        {failure && (
          <p role="alert" className="text-body text-destructive">
            {failure}
          </p>
        )}
        {siteKey === null && (
          <p className="text-body text-muted-foreground">
            {m.memes_report_error_send({ email: ABUSE_EMAIL })}
          </p>
        )}
        <p className="text-caption text-muted-foreground">
          {m.memes_report_abuse({ email: ABUSE_EMAIL })}
        </p>
      </div>
    </form>
  )
}
