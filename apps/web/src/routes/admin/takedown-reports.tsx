import {
  Button,
  Checkbox,
  DataTable,
  DetailList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  Textarea,
} from '@memewhirl/ui'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { adminListPage, adminListSearch, offsetOfPage } from '../../features/admin/list.ts'
import { isStepUpCancelled } from '../../features/admin/step-up/client.ts'
import { useStepUpCall } from '../../features/admin/step-up/step-up-provider.tsx'
import {
  canAcceptPictureAppeal,
  requiresRemovalBeforeReview,
} from '../../features/admin/takedown-policy.ts'
import {
  inspectAdminTakedownTarget,
  listAdminTakedownReports,
  removeAdminTakedownContent,
  reviewAdminTakedownReport,
  viewAdminTakedownContact,
} from '../../features/admin/takedown-reports.functions.ts'
import { AdminPage, adminTableLabels, Field, formatDateTime } from '../../features/admin/ui.tsx'
import { documentTitle } from '../../features/seo/document-title.ts'
import { m } from '../../paraglide-admin/messages.js'

type Report = Awaited<ReturnType<typeof listAdminTakedownReports>>['rows'][number]
type Decision = Exclude<Report['status'], 'open'>
type Review = (
  status: Decision,
  note: string,
  verifiedUrl?: string,
  sensitive?: boolean,
) => Promise<void>

const statusLabels = {
  open: m.admin_takedown_open,
  resolved: m.admin_takedown_resolved,
  rejected: m.admin_takedown_rejected,
  appeal_upheld: m.admin_takedown_appeal_upheld,
} satisfies Record<Report['status'], () => string>

const categoryLabels = {
  copyright: m.admin_takedown_copyright,
  likeness: m.admin_takedown_likeness,
  adult_or_minor: m.admin_takedown_adult_or_minor,
  humiliating: m.admin_takedown_humiliating,
  other: m.admin_takedown_other,
} satisfies Record<Report['category'], () => string>

function reportSearch(search: Record<string, unknown>) {
  const { offset, status } = adminListSearch(['status'])(search)
  return {
    offset,
    status:
      status === 'resolved' || status === 'rejected' || status === 'appeal_upheld'
        ? status
        : 'open',
  } as const
}

export const Route = createFileRoute('/admin/takedown-reports')({
  validateSearch: reportSearch,
  loaderDeps: ({ search }) => search,
  // 标题经 import() 取：beforeLoad 与 head 不拆包，静态导入后台文案会进所有页面的水合脚本
  beforeLoad: async ({ context }) => ({
    title: (await import('../../features/admin/takedown-titles.ts')).takedownReportsTitle(
      context.admin.locale,
    ),
  }),
  loader: ({ deps }) => listAdminTakedownReports({ data: deps }),
  head: ({ match }) => ({ meta: [{ title: documentTitle(match.context.title) }] }),
  component: TakedownReports,
})

function targetSummary(row: Report) {
  const text = (row.targetUrl ?? row.description ?? '').replace(/\s+/gu, ' ')
  const chars = Array.from(text)
  return chars.length > 100 ? `${chars.slice(0, 100).join('')}…` : text
}

function TakedownReports() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState('')
  const noticeRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => setReady(true), [])

  async function refreshAfterReview(restoreFocus: boolean) {
    setNotice(m.admin_takedown_saved())
    try {
      await router.invalidate({ sync: true })
    } catch {
      setNotice(m.admin_takedown_refresh_failed())
    }
    if (restoreFocus) {
      // 保存后原按钮会随列表行移除。如果管理员已经移到其他控件，保留其焦点。
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) noticeRef.current?.focus()
      })
    }
  }

  return (
    <AdminPage title={m.admin_takedown_title()}>
      {notice && (
        <p ref={noticeRef} tabIndex={-1} role="status">
          {notice}
        </p>
      )}
      <fieldset disabled={!ready} className="min-w-0">
        <DataTable
          label={m.admin_takedown_title()}
          labels={adminTableLabels()}
          rows={data.rows}
          getRowId={(row) => row.id}
          columns={[
            {
              id: 'time',
              header: m.admin_takedown_submitted(),
              cell: (row) => formatDateTime(row.createdAt),
            },
            {
              id: 'type',
              header: m.admin_takedown_type(),
              cell: (row) => categoryLabels[row.category](),
            },
            {
              id: 'target',
              header: m.admin_takedown_target(),
              cell: (row) => <p className="max-w-sm break-all">{targetSummary(row)}</p>,
            },
            { id: 'status', header: m.admin_status(), cell: (row) => statusLabels[row.status]() },
            {
              id: 'view',
              header: m.admin_action(),
              cell: (row) => <ReportDialog report={row} onReviewed={refreshAfterReview} />,
            },
          ]}
          page={adminListPage(search.offset, data)}
          onPageChange={(page) =>
            void navigate({ search: { ...search, offset: offsetOfPage(page) } })
          }
          filters={[
            {
              id: 'status',
              type: 'select',
              label: m.admin_status(),
              options: Object.entries(statusLabels).map(([value, label]) => ({
                value,
                label: label(),
              })),
            },
          ]}
          filterValues={{ status: search.status }}
          onFiltersChange={(values) =>
            void navigate({ search: reportSearch({ status: values.status }) })
          }
        />
      </fieldset>
    </AdminPage>
  )
}

type Contact = { status: 'loading' | 'failed' } | { status: 'ready'; email: string }

function ReportDialog({
  report,
  onReviewed,
}: {
  report: Report
  onReviewed(restoreFocus: boolean): Promise<void>
}) {
  const [contact, setContact] = useState<Contact | null>(null)
  const request = useRef<ReturnType<typeof viewAdminTakedownContact> | null>(null)

  const reviewCall = useStepUpCall(reviewAdminTakedownReport, {
    action: m.admin_takedown_decision(),
  })
  const canRemove = report.status === 'open' || report.status === 'resolved'

  function close() {
    request.current = null
    setContact(null)
  }

  async function changeOpen(open: boolean) {
    if (!open) return close()
    if (request.current) return
    // 每次打开只读取一次。重开同一条时，旧请求也不能覆盖新弹窗。
    const pending = viewAdminTakedownContact({ data: { id: report.id } })
    request.current = pending
    setContact({ status: 'loading' })
    try {
      const { contactEmail } = await pending
      if (request.current === pending) setContact({ status: 'ready', email: contactEmail })
    } catch {
      if (request.current === pending) setContact({ status: 'failed' })
    }
  }

  const review: Review = async (status, resolutionNote, verifiedUrl, sensitive) => {
    const opened = request.current
    const result = await reviewCall({
      data: {
        id: report.id,
        status,
        resolutionNote,
        ...(verifiedUrl && { verifiedUrl }),
        ...(sensitive && { sensitive }),
      },
    })
    if (isStepUpCancelled(result)) return
    const stillOpen = opened !== null && request.current === opened
    if (stillOpen) close()
    await onReviewed(stillOpen)
  }

  return (
    <Dialog open={contact !== null} onOpenChange={(open) => void changeOpen(open)}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          {m.admin_takedown_view()}
        </Button>
      </DialogTrigger>
      <DialogContent
        size="lg"
        className="max-h-dvh overflow-y-auto"
        closeLabel={m.admin_feedback_close()}
      >
        <DialogHeader>
          <DialogTitle>{m.admin_takedown_details()}</DialogTitle>
          <DialogDescription>
            {categoryLabels[report.category]()} · {formatDateTime(report.createdAt)}
          </DialogDescription>
        </DialogHeader>
        {contact && (
          <div className="grid gap-4">
            <DetailList
              fields={[
                { label: m.admin_status(), value: statusLabels[report.status]() },
                ...(report.targetUrl
                  ? [
                      {
                        label: m.admin_takedown_link(),
                        value: <span className="break-all">{report.targetUrl}</span>,
                      },
                    ]
                  : []),
                ...(report.description
                  ? [
                      {
                        label: m.admin_takedown_description(),
                        value: (
                          <p className="whitespace-pre-wrap break-all">{report.description}</p>
                        ),
                      },
                    ]
                  : []),
                {
                  label: m.admin_takedown_email(),
                  value:
                    contact.status === 'ready' ? (
                      <span className="break-all">{contact.email}</span>
                    ) : contact.status === 'failed' ? (
                      <span role="alert">{m.admin_takedown_email_failed()}</span>
                    ) : (
                      <span role="status">{m.admin_takedown_email_loading()}</span>
                    ),
                },
                ...(report.status !== 'open'
                  ? [
                      {
                        label: m.admin_review_note_field(),
                        value: (
                          <p className="whitespace-pre-wrap break-all">{report.resolutionNote}</p>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            {canRemove && (
              <div className="grid gap-2 border-t pt-4">
                <p>{m.admin_takedown_safety_policy()}</p>
                {(report.category === 'copyright' ||
                  report.category === 'likeness' ||
                  report.category === 'other') && <p>{m.admin_takedown_rights_policy()}</p>}
                <p>{m.admin_takedown_repeat_policy()}</p>
              </div>
            )}
            {(canRemove || report.enforcement) && (
              <EnforcementForm report={report} onReview={review} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

type Target = NonNullable<Awaited<ReturnType<typeof inspectAdminTakedownTarget>>>

function TargetDetails({ target }: { target: Pick<Target, 'fileId' | 'userId'> }) {
  return (
    <DetailList
      fields={[
        {
          label: m.admin_takedown_file_id(),
          value: <span className="break-all">{target.fileId}</span>,
        },
        {
          label: m.admin_takedown_uploader(),
          value: (
            <Link
              to="/admin/users/$id"
              params={{ id: target.userId }}
              target="_blank"
              rel="noopener"
              className="break-all underline"
            >
              {target.userId}
            </Link>
          ),
        },
      ]}
    />
  )
}

function EnforcementForm({ report, onReview }: { report: Report; onReview: Review }) {
  const [link, setLink] = useState('')
  const [target, setTarget] = useState<Target | null>(null)
  const [manual, setManual] = useState(false)
  const [looking, setLooking] = useState(true)
  const [lookupMessage, setLookupMessage] = useState('')
  const [markedSensitive, setMarkedSensitive] = useState(false)
  const removed = target?.removed === true
  const sensitive =
    report.category === 'adult_or_minor' || target?.sensitive === true || markedSensitive
  const needsSensitiveAction = sensitive && (!target?.sensitiveEnforced || !target.banned)
  const canAct = report.status === 'open' || (report.status === 'resolved' && !removed)
  const canReview =
    report.status === 'open' &&
    (removed
      ? !needsSensitiveAction
      : !report.enforcement && !(target && requiresRemovalBeforeReview(report.category, sensitive)))
  const canAcceptAppeal =
    report.status === 'open' && canAcceptPictureAppeal(report.category, sensitive, removed)
  const [removing, setRemoving] = useState(false)
  const [removeFailed, setRemoveFailed] = useState(false)
  const action = removed
    ? target.banned
      ? m.admin_takedown_confirm_sensitive()
      : m.admin_takedown_ban()
    : sensitive
      ? m.admin_takedown_remove_ban()
      : m.admin_takedown_remove()
  const remove = useStepUpCall(removeAdminTakedownContent, { action })

  useEffect(() => {
    let active = true
    inspectAdminTakedownTarget({ data: { id: report.id } })
      .then((matched) => {
        if (!active) return
        setTarget(matched)
        setManual(!matched)
      })
      .catch(() => {
        if (!active) return
        setManual(true)
        setLookupMessage(m.admin_takedown_lookup_failed())
      })
      .finally(() => {
        if (active) setLooking(false)
      })
    return () => {
      active = false
    }
  }, [report.id])

  async function locate(event: FormEvent) {
    event.preventDefault()
    if (looking || !link.trim()) return
    setLooking(true)
    setLookupMessage('')
    try {
      const matched = await inspectAdminTakedownTarget({
        data: { id: report.id, verifiedUrl: link.trim() },
      })
      setTarget(matched)
      if (!matched) setLookupMessage(m.admin_takedown_no_match())
    } catch {
      setLookupMessage(m.admin_takedown_lookup_failed())
    } finally {
      setLooking(false)
    }
  }

  async function takeDown() {
    if (!target || !canAct || removing || (sensitive && target.protectedAdmin)) return
    setRemoving(true)
    setRemoveFailed(false)
    try {
      const result = await remove({
        data: {
          id: report.id,
          ...(manual && !removed && { verifiedUrl: link.trim() }),
          sensitive,
          expectedFileId: target.fileId,
          expectedUserId: target.userId,
        },
      })
      if (!isStepUpCancelled(result)) setTarget({ ...target, ...result, removed: true })
    } catch {
      setRemoveFailed(true)
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="grid gap-3">
      {canAcceptAppeal && <p>{m.admin_takedown_appeal_help()}</p>}
      {manual && !removed && canAct && (
        <form className="grid gap-2" onSubmit={(event) => void locate(event)}>
          <p>{m.admin_takedown_locate_help()}</p>
          <Field label={m.admin_takedown_verified_link()} htmlFor="report-original-link">
            <Input
              type="url"
              id="report-original-link"
              required
              maxLength={2048}
              value={link}
              disabled={looking || removing}
              onChange={(event) => {
                setLink(event.target.value)
                setTarget(null)
                setLookupMessage('')
                setRemoveFailed(false)
              }}
            />
          </Field>
          <Button
            type="submit"
            variant="outline"
            className="justify-self-start"
            disabled={looking || removing || !link.trim()}
          >
            {m.admin_takedown_lookup()}
          </Button>
        </form>
      )}
      {looking && <p role="status">{m.admin_takedown_locating()}</p>}
      {lookupMessage && <p role="alert">{lookupMessage}</p>}
      {target && (
        <>
          {removed && (
            <p role="status">
              {target.banned ? m.admin_takedown_removed_banned() : m.admin_takedown_removed()}
            </p>
          )}
          <TargetDetails target={target} />
          {canAct && target.protectedAdmin && <p>{m.admin_takedown_protected()}</p>}
          {canAct && report.category !== 'adult_or_minor' && !target.sensitive && (
            <Label className="flex items-center gap-2">
              <Checkbox
                checked={sensitive}
                disabled={removing || looking}
                onCheckedChange={setMarkedSensitive}
              />
              {m.admin_takedown_sensitive()}
            </Label>
          )}
          {removed && canAct && needsSensitiveAction && (
            <p>
              {target.banned
                ? m.admin_takedown_confirm_before_review()
                : m.admin_takedown_ban_before_review()}
            </p>
          )}
          {canAct && (!removed || needsSensitiveAction) && (
            <Button
              type="button"
              variant="destructive"
              className="justify-self-start"
              disabled={removing || looking || (sensitive && target.protectedAdmin)}
              onClick={() => void takeDown()}
            >
              {action}
            </Button>
          )}
        </>
      )}
      {removeFailed && <p role="alert">{m.admin_takedown_remove_failed()}</p>}
      {canReview && !looking && !removing && (
        <ReviewForm
          canUphold={removed}
          canAcceptAppeal={canAcceptAppeal}
          onReview={(status, note) =>
            onReview(
              status,
              note,
              manual && target && !removed ? link.trim() : undefined,
              sensitive,
            )
          }
        />
      )}
    </div>
  )
}

function ReviewForm({
  canUphold,
  canAcceptAppeal = false,
  onReview,
}: {
  canUphold: boolean
  canAcceptAppeal?: boolean
  onReview(status: Decision, note: string): Promise<void>
}) {
  const [decision, setDecision] = useState<Decision | ''>('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const resolutionNote = note.trim()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!decision || !resolutionNote || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onReview(decision, resolutionNote)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="grid gap-3 border-t pt-4" onSubmit={(event) => void save(event)}>
      <Field
        label={m.admin_takedown_decision()}
        htmlFor="report-decision"
        description={!canUphold && m.admin_takedown_review_first_remove()}
      >
        <Select
          value={decision}
          disabled={saving}
          required
          onValueChange={(value) => {
            if (value === 'resolved' || value === 'rejected' || value === 'appeal_upheld')
              setDecision(value)
          }}
        >
          <SelectTrigger id="report-decision" placeholder={m.admin_takedown_choose()} />
          <SelectContent>
            <SelectItem index={0} value="resolved" disabled={!canUphold}>
              {statusLabels.resolved()}
            </SelectItem>
            <SelectItem index={1} value="rejected">
              {statusLabels.rejected()}
            </SelectItem>
            {canAcceptAppeal && (
              <SelectItem index={2} value="appeal_upheld">
                {statusLabels.appeal_upheld()}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </Field>
      <Field label={m.admin_review_note_field()} htmlFor="report-review-note">
        <Textarea
          id="report-review-note"
          required
          maxLength={2000}
          value={note}
          disabled={saving}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
      {failed && (
        <p role="alert" className="text-destructive">
          {m.admin_takedown_save_failed()}
        </p>
      )}
      <Button
        className="justify-self-start"
        type="submit"
        disabled={saving || !decision || !resolutionNote}
      >
        {m.admin_takedown_save()}
      </Button>
    </form>
  )
}
