import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@memewhirl/ui'
import { ArrowDown, ChevronDown, Clock, Info } from '@memewhirl/ui/icons'
import { ChoiceGroup, type ChoiceOption, CircleAlert, ReceiptText } from '@memewhirl/ui/project'
import { type ReactNode, useId, useState } from 'react'
import { m } from '../../../paraglide/messages.js'
import {
  amortized,
  balanceFit,
  type Cost,
  cost,
  effectiveRate,
  type FieldError,
  isStale,
  type Parsed,
  parseMoney,
  parseSeconds,
  parseWhole,
} from '../calculate.ts'
import {
  amountLabel,
  formatAmount,
  formatCount,
  formatCredits,
  formatDate,
  formatDeadline,
  formatMoney,
} from '../format.ts'
import { findRate, type PlatformId, RATES, type RateRow, type Resolution } from '../rates.ts'
import { SourceLink, useNow } from './parts.tsx'

// 计算器（openspec add-kling-cost-page design D2–D4）：输入只在组件状态里，不发请求、不写地址与存储。

type Source = 'web' | 'api' | 'third'
type Third = Exclude<PlatformId, 'kling-api'>
type Mode = 'direct' | 'draft' | 'convert'

const THIRD: readonly Third[] = ['fal', 'venice', 'recraft', 'replicate']
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'] as const

interface Settings {
  source: Source
  third: Third
  mode: Mode
  resolution: Resolution
}

const NO_CREDITS = { clip: '', draft: '', convert: '' }

/** 有转换费率的平台才提供「草稿转 1080p」；网页账户由访客手填，始终提供 */
function canConvert(rates: readonly RateRow[], { source, third }: Settings) {
  if (source === 'web') return true
  const row = findRate(rates, source === 'api' ? 'kling-api' : third, 'convert', '1080p')
  return row !== undefined && row.rate !== null
}

export function Calculator({ rates = RATES }: { rates?: readonly RateRow[] }) {
  const now = useNow()
  const [settings, setSettings] = useState<Settings>({
    source: 'third',
    third: 'fal',
    mode: 'direct',
    resolution: '1080p',
  })
  const [seconds, setSeconds] = useState('5')
  const [clips, setClips] = useState('1')
  const [drafts, setDrafts] = useState('1')
  const [credits, setCredits] = useState(NO_CREDITS)
  const [balance, setBalance] = useState('')
  const [cleared, setCleared] = useState(false)
  const [paidOpen, setPaidOpen] = useState(false)
  const [paid, setPaid] = useState('')
  const [currency, setCurrency] = useState<string>('USD')
  const [paidCredits, setPaidCredits] = useState('')

  const { source, third, mode, resolution } = settings
  const web = source === 'web'
  const platform: PlatformId = source === 'api' ? 'kling-api' : third
  const convertible = canConvert(rates, settings)

  // 换平台、流程或画质后，手填的扣分对不上新设置：清空扣分、保留余额
  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch }
    if (next.mode === 'convert' && !canConvert(rates, next)) next.mode = 'direct'
    if (
      next.source === settings.source &&
      next.third === settings.third &&
      next.mode === settings.mode &&
      next.resolution === settings.resolution
    )
      return
    setCleared(next.source === 'web' && Object.values(credits).some((value) => value !== ''))
    setCredits(NO_CREDITS)
    setSettings(next)
  }
  const editCredits = (patch: Partial<typeof NO_CREDITS>) => {
    setCleared(false)
    setCredits({ ...credits, ...patch })
  }

  // 本次估算用到的费率行：直出或草稿一行，转换再加一行
  const row = findRate(rates, platform, 'direct', mode === 'direct' ? resolution : '480p')
  const convertRow = mode === 'convert' ? findRate(rates, platform, 'convert', '1080p') : undefined
  const range = row?.seconds ?? { min: 3, max: 45 }

  const parsedClips = parseWhole(clips, 1)
  const parsedDrafts = parseWhole(drafts, 1)
  const parsedSeconds = parseSeconds(seconds, range)
  const parsedBalance = parseWhole(balance, 0)
  const costFields: Parsed[] =
    mode === 'direct'
      ? [parseWhole(credits.clip, 1)]
      : mode === 'draft'
        ? [parseWhole(credits.draft, 1)]
        : [parseWhole(credits.draft, 1), parseWhole(credits.convert, 1)]
  const parsedPaid = parseMoney(paid)
  const parsedPaidCredits = parseWhole(paidCredits, 1)

  /** 手填项还没填时不报错，结果区说明要填什么；其余错误当场写在字段下 */
  const optional = (raw: string, parsed: Parsed) => (raw.trim() === '' ? undefined : parsed.error)
  const paidStarted = paidOpen && (paid.trim() !== '' || paidCredits.trim() !== '')

  const quantityErrors = [parsedClips.error, mode === 'convert' ? parsedDrafts.error : undefined]
  const webBlank =
    balance.trim() === '' ||
    (mode === 'direct'
      ? [credits.clip]
      : mode === 'draft'
        ? [credits.draft]
        : [credits.draft, credits.convert]
    ).some((value) => value.trim() === '')
  const invalid = web
    ? [...quantityErrors, optional(balance, parsedBalance)].some(Boolean) ||
      costFields.some((field) => field.error && field.error !== 'required')
    : [...quantityErrors, parsedSeconds.error].some(Boolean)

  const clipCount = parsedClips.value ?? 1
  const draftCount = parsedDrafts.value ?? 1
  const effective = row && effectiveRate(row, now)
  const effectiveConvert = convertRow && effectiveRate(convertRow, now)

  let result: Cost | null | 'invalid' | 'blank' | 'no-rate'
  if (invalid) result = 'invalid'
  else if (web) {
    const [first, second] = costFields
    result = webBlank
      ? 'blank'
      : cost(
          mode === 'convert'
            ? {
                clips: clipCount,
                drafts: draftCount,
                draftPrice: first?.value ?? 0,
                finalPrice: second?.value ?? 0,
              }
            : { clips: clipCount, finalPrice: first?.value ?? 0 },
        )
  } else {
    const length = parsedSeconds.value ?? range.min
    const rate = effective?.rate ?? null
    const convertRate = effectiveConvert?.rate ?? null
    if (rate === null || (mode === 'convert' && convertRate === null)) result = 'no-rate'
    else
      result = cost(
        mode === 'convert' && convertRate !== null
          ? {
              clips: clipCount,
              drafts: draftCount,
              draftPrice: rate * length,
              finalPrice: convertRate * length,
            }
          : { clips: clipCount, finalPrice: rate * length },
      )
  }

  const platformName = web
    ? m.kling_cost_calc_source_web()
    : source === 'api'
      ? m.kling_cost_calc_source_api()
      : (row?.name ?? third)
  const amount = (value: number) =>
    web ? formatCredits(value) : formatAmount(value, row?.unit ?? 'usd')

  const sources: ChoiceOption<Source>[] = [
    { value: 'web', label: m.kling_cost_calc_source_web() },
    { value: 'api', label: m.kling_cost_calc_source_api() },
    { value: 'third', label: m.kling_cost_calc_source_third() },
  ]
  const modes: ChoiceOption<Mode>[] = [
    { value: 'direct', label: m.kling_cost_calc_mode_direct() },
    { value: 'draft', label: m.kling_cost_calc_mode_draft() },
    ...(convertible
      ? [{ value: 'convert' as const, label: m.kling_cost_calc_mode_upgrade() }]
      : []),
  ]
  const perClip = mode === 'draft' ? m.kling_cost_result_per_draft : m.kling_cost_result_per_clip

  return (
    <div
      data-kling-calculator
      data-clarity-mask="true"
      // 没有脚本时控件点了没反应，整块隐藏。用媒体条件而不是 <noscript> 里的 <style>：
      // 构建期内联关键样式会把那段样式提出来，变成对所有人生效
      className="grid items-start gap-4 noscript:hidden lg:grid-cols-2 lg:gap-6"
    >
      <div className="grid gap-4 rounded-lg border bg-card p-4 md:p-6">
        <Choice
          label={m.kling_cost_calc_source_label()}
          options={sources}
          value={source}
          onChange={(value) => change({ source: value })}
          hint={
            source === 'web'
              ? m.kling_cost_calc_source_web_hint()
              : source === 'api'
                ? m.kling_cost_calc_source_api_hint()
                : undefined
          }
        />
        {source === 'third' && (
          <Picker
            label={m.kling_cost_calc_platform_label()}
            options={THIRD.map((id) => ({
              value: id,
              label: findRate(rates, id, 'direct', '480p')?.name ?? id,
            }))}
            value={third}
            onChange={(value) => change({ third: value })}
          />
        )}
        <Choice
          label={m.kling_cost_calc_mode_label()}
          options={modes}
          value={mode}
          onChange={(value) => change({ mode: value })}
          hint={
            mode === 'draft'
              ? m.kling_cost_calc_mode_draft_hint()
              : convertible
                ? undefined
                : platform === 'replicate'
                  ? m.kling_cost_calc_mode_upgrade_replicate()
                  : m.kling_cost_calc_mode_upgrade_unsupported({ platform: platformName })
          }
        />
        {mode === 'direct' && (
          <div className="grid gap-2">
            <FieldLabel>{m.kling_cost_calc_resolution_label()}</FieldLabel>
            <ChoiceGroup
              label={m.kling_cost_calc_resolution_label()}
              value={resolution}
              onChange={(value) => change({ resolution: value })}
              className="grid-cols-2"
              options={[
                { value: '480p', label: '480p' },
                { value: '1080p', label: '1080p' },
              ]}
            />
          </div>
        )}
        <div
          className={cn(
            'grid items-start gap-4',
            (web ? mode === 'convert' : true) && 'grid-cols-2',
            !web && mode === 'convert' && 'sm:grid-cols-3',
          )}
        >
          {!web && (
            <NumberField
              label={m.kling_cost_calc_seconds_label()}
              value={seconds}
              onChange={setSeconds}
              unit={m.kling_cost_calc_seconds_unit()}
              hint={m.kling_cost_calc_seconds_hint(range)}
              error={errorText(parsedSeconds.error, range)}
            />
          )}
          <NumberField
            label={
              mode === 'draft'
                ? m.kling_cost_calc_drafts_count_label()
                : m.kling_cost_calc_clips_label()
            }
            value={clips}
            onChange={setClips}
            error={errorText(parsedClips.error)}
          />
          {mode === 'convert' && (
            <NumberField
              label={m.kling_cost_calc_drafts_label()}
              value={drafts}
              onChange={setDrafts}
              hint={m.kling_cost_calc_drafts_hint()}
              error={errorText(parsedDrafts.error)}
              className={web ? undefined : 'max-sm:col-span-2'}
            />
          )}
        </div>
        {web && (
          <div className="grid gap-4 border-t pt-4">
            {cleared && (
              <Notice icon={<Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}>
                {m.kling_cost_calc_web_reset_notice()}
              </Notice>
            )}
            <div className="grid grid-cols-2 items-start gap-4">
              {mode === 'direct' ? (
                <NumberField
                  label={m.kling_cost_calc_web_credits_clip_label()}
                  value={credits.clip}
                  onChange={(clip) => editCredits({ clip })}
                  unit={m.kling_cost_calc_web_credits_unit()}
                  error={errorText(optional(credits.clip, parseWhole(credits.clip, 1)))}
                />
              ) : (
                <NumberField
                  label={m.kling_cost_calc_web_credits_draft_label()}
                  value={credits.draft}
                  onChange={(draft) => editCredits({ draft })}
                  unit={m.kling_cost_calc_web_credits_unit()}
                  error={errorText(optional(credits.draft, parseWhole(credits.draft, 1)))}
                />
              )}
              {mode === 'convert' && (
                <NumberField
                  label={m.kling_cost_calc_web_credits_convert_label()}
                  value={credits.convert}
                  onChange={(convert) => editCredits({ convert })}
                  unit={m.kling_cost_calc_web_credits_unit()}
                  error={errorText(optional(credits.convert, parseWhole(credits.convert, 1)))}
                />
              )}
              <NumberField
                label={m.kling_cost_calc_web_balance_label()}
                value={balance}
                onChange={setBalance}
                unit={m.kling_cost_calc_web_credits_unit()}
                error={errorText(optional(balance, parsedBalance))}
                className={mode === 'convert' ? 'col-span-2' : undefined}
              />
            </div>
            <Collapsible open={paidOpen} onOpenChange={setPaidOpen}>
              <CollapsibleTrigger asChild>
                <Button
                  variant="link"
                  className="group h-11 w-full justify-between px-0 font-semibold has-[>svg]:px-0"
                >
                  {m.kling_cost_calc_web_paid_toggle()}
                  <ChevronDown
                    aria-hidden="true"
                    className="transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                  />
                </Button>
              </CollapsibleTrigger>
              {/* 内边距给聚焦环留位置，展开动画的裁剪不会切掉它 */}
              <CollapsibleContent className="-mx-1 px-1">
                <div className="grid grid-cols-2 items-start gap-4 py-2">
                  <NumberField
                    label={m.kling_cost_calc_web_paid_label()}
                    value={paid}
                    onChange={setPaid}
                    decimal
                    error={paidStarted ? errorText(parsedPaid.error) : undefined}
                  />
                  <Picker
                    label={m.kling_cost_calc_web_paid_currency_label()}
                    options={CURRENCIES.map((code) => ({ value: code, label: code }))}
                    value={currency}
                    onChange={setCurrency}
                  />
                  <NumberField
                    label={m.kling_cost_calc_web_paid_credits_label()}
                    value={paidCredits}
                    onChange={setPaidCredits}
                    unit={m.kling_cost_calc_web_credits_unit()}
                    hint={m.kling_cost_calc_web_paid_hint()}
                    error={paidStarted ? errorText(parsedPaidCredits.error) : undefined}
                    className="col-span-2"
                  />
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        )}
      </div>

      <div className="grid gap-4">
        <div className="grid gap-4 rounded-lg border bg-card p-4 md:p-6">
          <div className="flex items-center justify-between gap-4 border-b pb-4">
            <h3 className="flex items-center gap-2 font-semibold text-title">
              <ReceiptText aria-hidden="true" className="size-5 shrink-0" />
              {m.kling_cost_result_title()}
            </h3>
            <span className="text-body text-muted-foreground">{platformName}</span>
          </div>
          {/* 整块结果一处礼貌播报 */}
          <div role="status" aria-atomic="true" className="grid gap-4">
            {result === null || typeof result === 'string' ? (
              <div className="grid gap-3">
                <span
                  aria-hidden="true"
                  className="font-display text-muted-foreground text-poster-md"
                >
                  —
                </span>
                <p className="text-title">
                  {result === 'blank'
                    ? m.kling_cost_empty_web()
                    : result === 'no-rate'
                      ? m.kling_cost_empty_rate({ platform: platformName })
                      : result === null
                        ? m.kling_cost_error_too_large()
                        : m.kling_cost_result_fix()}
                </p>
              </div>
            ) : (
              <>
                <dl className="grid gap-3">
                  <div className="flex flex-col-reverse gap-2">
                    <dt className="text-muted-foreground text-title">
                      {totalLabel(mode, clipCount)}
                    </dt>
                    <dd className="break-words font-display text-poster-md uppercase md:text-poster-lg">
                      {amount(result.total)}
                    </dd>
                  </div>
                  {mode === 'convert' && (
                    <>
                      <Line
                        label={amountLabel((value) =>
                          draftCount === 1
                            ? m.kling_cost_result_line_drafts_one({ amount: value })
                            : m.kling_cost_result_line_drafts({
                                drafts: formatCount(draftCount),
                                amount: value,
                              }),
                        )}
                        value={amount(result.drafts)}
                      />
                      <Line
                        label={amountLabel((value) =>
                          m.kling_cost_result_line_conversion({ amount: value }),
                        )}
                        value={amount(result.final)}
                      />
                    </>
                  )}
                  <Line
                    strong
                    label={amountLabel((value) => perClip({ amount: value }))}
                    value={amount(result.perClip)}
                  />
                </dl>
                {web && (
                  <div className="grid gap-2 border-t pt-4 text-title">
                    <BalanceLines
                      draft={mode === 'draft'}
                      count={clipCount}
                      {...balanceFit(parsedBalance.value ?? 0, result.perClip, result.total)}
                    />
                    <PaidLine
                      show={paidStarted}
                      draft={mode === 'draft'}
                      paid={parsedPaid.value}
                      credits={parsedPaidCredits.value}
                      perClip={result.perClip}
                      currency={currency}
                    />
                  </div>
                )}
              </>
            )}
            {!web && <RateNotices rows={[row, convertRow]} now={now} platform={platformName} />}
          </div>
          {!web && row && (
            <div className="grid gap-2 border-t pt-4 text-body text-muted-foreground">
              <div>
                <SourceLink href={(convertRow ?? row).sourceUrl} platform={row.name} />
              </div>
              <p>
                {m.kling_cost_result_source({
                  platform: platformName,
                  date: formatDate(
                    convertRow && convertRow.checkedAt < row.checkedAt
                      ? convertRow.checkedAt
                      : row.checkedAt,
                  ),
                })}
              </p>
              {row.unit === 'usd' && <p>{m.kling_cost_result_rounding()}</p>}
            </div>
          )}
        </div>
        <a
          href="#compare"
          className="inline-flex items-center gap-1 justify-self-start rounded-sm font-semibold text-body text-primary-text underline underline-offset-4 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--focus-ring) pointer-coarse:min-h-11"
        >
          {m.kling_cost_compare_title()}
          <ArrowDown aria-hidden="true" className="size-4 shrink-0" />
        </a>
      </div>
    </div>
  )
}

function errorText(error: FieldError | undefined, range = { min: 3, max: 45 }): string | undefined {
  switch (error) {
    case undefined:
      return undefined
    case 'required':
      return m.kling_cost_error_required()
    case 'whole':
      return m.kling_cost_error_whole()
    case 'negative':
      return m.kling_cost_error_negative()
    case 'min_one':
      return m.kling_cost_error_min_one()
    case 'seconds_range':
      return m.kling_cost_error_seconds_range(range)
    case 'too_large':
      return m.kling_cost_error_too_large()
  }
}

function totalLabel(mode: Mode, count: number) {
  return amountLabel((amount) => {
    const values = { count: formatCount(count), amount }
    if (mode === 'draft')
      return count === 1
        ? m.kling_cost_result_total_drafts_one({ amount })
        : m.kling_cost_result_total_drafts(values)
    return count === 1
      ? m.kling_cost_result_total_clips_one({ amount })
      : m.kling_cost_result_total_clips(values)
  })
}

/** 余额能做几条、还缺多少；只做一条或只缺一分时用单数句子 */
function BalanceLines({
  draft,
  count,
  covers,
  missing,
}: {
  draft: boolean
  count: number
  covers: number
  missing: number
}) {
  const total = formatCount(count)
  if (missing === 0)
    return (
      <p className="font-semibold">
        {count === 1
          ? m.kling_cost_result_web_fit_all_one()
          : draft
            ? m.kling_cost_result_web_fit_all_drafts({ total })
            : m.kling_cost_result_web_fit_all({ total })}
      </p>
    )
  const fit = { count: formatCount(covers), total }
  const short = { missing: formatCount(missing), total }
  return (
    <>
      <p className="font-semibold">
        {count === 1
          ? m.kling_cost_result_web_fit_one()
          : draft
            ? m.kling_cost_result_web_fit_drafts(fit)
            : m.kling_cost_result_web_fit(fit)}
      </p>
      <p>
        {missing === 1
          ? m.kling_cost_result_web_short_one()
          : count === 1
            ? m.kling_cost_result_web_short_single({ missing: short.missing })
            : draft
              ? m.kling_cost_result_web_short_drafts(short)
              : m.kling_cost_result_web_short(short)}
      </p>
    </>
  )
}

function PaidLine({
  show,
  draft,
  paid,
  credits,
  perClip,
  currency,
}: {
  show: boolean
  draft: boolean
  paid: number | undefined
  credits: number | undefined
  perClip: number
  currency: string
}) {
  if (!show || paid === undefined || credits === undefined) return null
  const value = amortized(paid, perClip, credits)
  if (value === null) return <p>{m.kling_cost_error_too_large()}</p>
  const amount = formatMoney(value, currency)
  return (
    <p className="text-body text-muted-foreground">
      {draft
        ? m.kling_cost_result_web_money_drafts({ amount })
        : m.kling_cost_result_web_money({ amount })}
    </p>
  )
}

/** 复核提示与限时价说明：同一句只出现一次 */
function RateNotices({
  rows,
  now,
  platform,
}: {
  rows: readonly (RateRow | undefined)[]
  now: number | null
  platform: string
}) {
  const used = rows.filter((row) => row !== undefined)
  const promos = used.flatMap((row) => {
    if (!row.promo) return []
    const { promo } = effectiveRate(row, now)
    const expires = formatDeadline(row.promo)
    if (promo === 'active') return [m.kling_cost_promo_active({ expires })]
    if (promo === 'expired')
      return [
        row.rate === null
          ? m.kling_cost_promo_expired_no_standard({ expires, platform })
          : m.kling_cost_promo_expired({ expires }),
      ]
    return []
  })
  const stale = used
    .map((row) => row.checkedAt)
    .sort()
    .find((checkedAt) => isStale(checkedAt, now))
  const notices = [
    ...new Set(promos),
    ...(stale ? [m.kling_cost_stale({ date: formatDate(stale), platform })] : []),
  ]
  return notices.map((text) => (
    <Notice key={text} icon={<Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}>
      {text}
    </Notice>
  ))
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-muted p-3 text-body">
      {icon}
      <span>{children}</span>
    </p>
  )
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-baseline justify-between gap-x-4 text-title',
        strong && 'font-semibold',
      )}
    >
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="min-w-0 break-words tabular-nums">{value}</dd>
    </div>
  )
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <p className="font-semibold text-body">{children}</p>
}

/** 手机与窄双栏用下拉，宽度够时用同一组选项的单选按钮（设计稿） */
function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  hint,
}: {
  label: string
  options: readonly ChoiceOption<T>[]
  value: T
  onChange: (value: T) => void
  hint?: string | undefined
}) {
  return (
    <div className="grid gap-2">
      <div className="md:hidden lg:block xl:hidden">
        <Picker label={label} options={options} value={value} onChange={onChange} />
      </div>
      <div className="hidden gap-2 md:grid lg:hidden xl:grid">
        <FieldLabel>{label}</FieldLabel>
        <ChoiceGroup
          label={label}
          options={options}
          value={value}
          onChange={onChange}
          className="auto-cols-auto grid-flow-col"
        />
      </div>
      {hint && <p className="text-body text-muted-foreground">{hint}</p>}
    </div>
  )
}

function Picker<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="grid gap-2">
      <FieldLabel>{label}</FieldLabel>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger
          aria-label={label}
          placeholder={label}
          valueLabel={options.find((option) => option.value === value)?.label}
          className="h-11 w-full min-w-0"
        />
        <SelectContent>
          {options.map((option, index) => (
            <SelectItem key={option.value} index={index} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function NumberField({
  label,
  value,
  onChange,
  unit,
  hint,
  error,
  decimal = false,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  unit?: string | undefined
  hint?: string | undefined
  error?: string | undefined
  decimal?: boolean
  className?: string | undefined
}) {
  const id = useId()
  const note = error ?? hint
  return (
    <div className={cn('grid content-start gap-2', className)}>
      <Label htmlFor={id} className="font-semibold leading-5">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          type="text"
          inputMode={decimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          className={cn('h-11', unit && 'pr-16')}
        />
        {unit && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-body text-muted-foreground"
          >
            {unit}
          </span>
        )}
      </div>
      {note && (
        <p
          id={`${id}-note`}
          className={cn(
            'flex items-start gap-1 text-body',
            error ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {error && <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
          <span>{note}</span>
        </p>
      )}
    </div>
  )
}
