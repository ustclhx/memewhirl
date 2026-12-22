import type { ReactNode } from 'react'
import { m } from '../../../paraglide/messages.js'
import { cost, isStale } from '../calculate.ts'
import { clipPrice } from '../faq.ts'
import { formatCell, formatDate, formatRateCell, formatUsd } from '../format.ts'
import { findRate, KLING_WEB, type PlatformId, RATES, type RateRow } from '../rates.ts'
import { Section, SourceLink, useNow } from './parts.tsx'

const conditions: Record<RateRow['condition'], () => string> = {
  kling_cost_row_kling_api: m.kling_cost_row_kling_api,
  kling_cost_row_fal: m.kling_cost_row_fal,
  kling_cost_row_venice: m.kling_cost_row_venice,
  kling_cost_row_recraft: m.kling_cost_row_recraft,
  kling_cost_row_replicate: m.kling_cost_row_replicate,
}

const units: Record<RateRow['unit'], () => string> = {
  // 货币代码不是文案，与费率数据一样直接写
  usd: () => 'USD',
  units: m.kling_cost_unit_units,
  recraft: m.kling_cost_unit_recraft,
}

const ORDER: readonly PlatformId[] = ['kling-api', 'fal', 'venice', 'recraft', 'replicate']

/** 窄屏把表格排成卡片（改了 display）后浏览器不再按表格朗读，显式补回各层角色 */
const role = {
  table: { role: 'table' },
  rowgroup: { role: 'rowgroup' },
  row: { role: 'row' },
  columnheader: { role: 'columnheader' },
  rowheader: { role: 'rowheader' },
  cell: { role: 'cell' },
} as const

/** 例句：依赖的费率有一项未确认就整句不显示 */
function examples(rates: readonly RateRow[]) {
  const venice = clipPrice(rates, 'venice', '480p', 5)
  const fal = clipPrice(rates, 'fal', '480p', 5)
  const replicate = clipPrice(rates, 'replicate', '480p', 5)
  const convert = findRate(rates, 'fal', 'convert', '1080p')
  const workflow =
    fal !== null && convert && convert.rate !== null
      ? cost({ clips: 1, drafts: 2, draftPrice: fal, finalPrice: convert.rate * 5 })
      : null
  return {
    first:
      venice !== null && fal !== null
        ? m.kling_cost_compare_example_480({
            venice_5s_480: formatUsd(venice),
            fal_5s_480: formatUsd(fal),
          })
        : '',
    replicate:
      replicate !== null
        ? m.kling_cost_compare_example_replicate({ replicate_5s_480: formatUsd(replicate) })
        : '',
    workflow:
      workflow && convert
        ? m.kling_cost_compare_example_workflow({
            fal_5s_two_drafts_and_conversion: formatUsd(workflow.total),
            fal_checked_date: formatDate(convert.checkedAt),
          })
        : '',
  }
}

/**
 * 价格对比（锚点 #compare）。只有一份表格标记：1280 起按表格排，以下每个平台一张卡片、数值前带列名。
 */
export function Compare({ rates = RATES }: { rates?: readonly RateRow[] }) {
  const now = useNow(rates)
  const text = examples(rates)
  return (
    <Section
      id="compare"
      title={m.kling_cost_compare_title()}
      intro={
        <div className="grid max-w-3xl gap-3 text-muted-foreground text-title">
          <p>{m.kling_cost_compare_intro()}</p>
          {(text.first || text.replicate) && (
            <p>{[text.first, text.replicate].filter(Boolean).join(' ')}</p>
          )}
          <p>{[m.kling_cost_compare_method(), text.workflow].filter(Boolean).join(' ')}</p>
        </div>
      }
    >
      <div className="grid gap-4">
        <div className="xl:rounded-lg xl:border xl:bg-card xl:px-6">
          <table
            {...role.table}
            aria-labelledby="compare-title"
            className="block w-full border-collapse text-left xl:table"
          >
            <thead {...role.rowgroup} className="hidden xl:table-header-group">
              <tr {...role.row} className="border-b">
                {[
                  m.kling_cost_compare_col_platform(),
                  m.kling_cost_compare_col_480(),
                  m.kling_cost_compare_col_1080(),
                  m.kling_cost_compare_col_5s(),
                  m.kling_cost_compare_col_10s(),
                  m.kling_cost_compare_col_limits(),
                  m.kling_cost_compare_col_source(),
                ].map((label) => (
                  <th
                    key={label}
                    {...role.columnheader}
                    scope="col"
                    className="py-4 pr-4 align-bottom font-semibold text-body last:pr-0"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody {...role.rowgroup} className="grid gap-4 md:grid-cols-2 xl:table-row-group">
              <Row
                name={m.kling_cost_calc_source_web()}
                linkName="Kling"
                unit={m.kling_cost_unit_credits()}
                values={['—', '—', '—', '—']}
                condition={m.kling_cost_row_kling_web()}
                href={KLING_WEB.sourceUrl}
                checkedAt={KLING_WEB.checkedAt}
              />
              {ORDER.map((platform) => {
                const draft = findRate(rates, platform, 'direct', '480p')
                const full = findRate(rates, platform, 'direct', '1080p')
                const row = draft ?? full
                if (!row) return null
                const missing = m.kling_cost_compare_rate_unverified()
                const pair = (seconds: number) => {
                  if (draft?.rate == null && full?.rate == null) return missing
                  return [draft, full]
                    .map((item) =>
                      item?.rate == null ? missing : formatCell(item.rate * seconds, item.unit),
                    )
                    .join(' / ')
                }
                const perSecond = (item: RateRow | undefined) =>
                  item?.rate == null ? missing : formatRateCell(item.rate, item.unit)
                const unverified =
                  platform === 'replicate' && (draft?.rate == null || full?.rate == null)
                return (
                  <Row
                    key={platform}
                    name={platform === 'kling-api' ? m.kling_cost_calc_source_api() : row.name}
                    linkName={row.name}
                    unit={units[row.unit]()}
                    values={[perSecond(draft), perSecond(full), pair(5), pair(10)]}
                    condition={[
                      conditions[row.condition](),
                      unverified && m.kling_cost_row_replicate_unverified(),
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    href={row.sourceUrl}
                    checkedAt={row.checkedAt}
                    stale={
                      isStale(row.checkedAt, now)
                        ? m.kling_cost_stale({
                            date: formatDate(row.checkedAt),
                            platform: row.name,
                          })
                        : undefined
                    }
                  />
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="max-w-3xl text-body text-muted-foreground">
          {m.kling_cost_compare_1080_note()} {m.kling_cost_compare_footnote()}
        </p>
      </div>
    </Section>
  )
}

function Row({
  name,
  linkName = name,
  unit,
  values,
  condition,
  href,
  checkedAt,
  stale,
}: {
  name: string
  /** 外链文案里的平台名；省略时同行名 */
  linkName?: string
  unit: string
  values: readonly [string, string, string, string]
  condition: string
  href: string
  checkedAt: string
  stale?: string | undefined
}) {
  const labels = [
    m.kling_cost_compare_col_480(),
    m.kling_cost_compare_col_1080(),
    m.kling_cost_compare_col_5s(),
    m.kling_cost_compare_col_10s(),
  ] as const
  return (
    <tr
      {...role.row}
      className="flex flex-col rounded-lg border bg-card p-4 xl:table-row xl:rounded-none xl:border-0 xl:border-b xl:bg-transparent xl:last:border-b-0"
    >
      <th
        {...role.rowheader}
        scope="row"
        className="flex items-baseline justify-between gap-4 pb-3 align-top font-normal xl:table-cell xl:py-6 xl:pr-4"
      >
        <span className="font-display text-poster-sm uppercase xl:block xl:font-sans xl:font-semibold xl:text-title xl:normal-case">
          {name}
        </span>
        <span className="shrink-0 text-body text-muted-foreground">{unit}</span>
      </th>
      {values.map((value, index) => (
        <Cell key={labels[index]} label={labels[index] ?? ''}>
          {value}
        </Cell>
      ))}
      <td
        {...role.cell}
        className="border-t pt-3 text-body text-muted-foreground xl:max-w-64 xl:border-0 xl:py-6 xl:pr-4 xl:align-top"
      >
        {condition}
        {stale && <span className="mt-2 block text-foreground">{stale}</span>}
      </td>
      <td
        {...role.cell}
        className="mt-auto flex flex-wrap items-center justify-between gap-x-4 pt-3 xl:table-cell xl:py-6 xl:align-top"
      >
        <SourceLink href={href} platform={linkName} />
        <span className="text-caption text-muted-foreground xl:mt-1 xl:block">
          {m.kling_cost_compare_checked({ date: formatDate(checkedAt) })}
        </span>
      </td>
    </tr>
  )
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td
      {...role.cell}
      className="flex items-baseline justify-between gap-4 border-t py-2 font-semibold text-title tabular-nums xl:table-cell xl:border-0 xl:py-6 xl:pr-4 xl:align-top xl:text-body"
    >
      {/* 卡片版式里列名写在数值前；表格版式由表头表达 */}
      <span className="font-normal text-body text-muted-foreground xl:hidden">{label}</span>
      <span className="whitespace-nowrap">{children}</span>
    </td>
  )
}
