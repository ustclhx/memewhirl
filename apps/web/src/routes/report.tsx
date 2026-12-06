import { createFileRoute } from '@tanstack/react-router'
import { MarketingShell } from '../features/marketing/marketing-shell.tsx'
import { PageBreadcrumb, staticTrail } from '../features/marketing/page-links.tsx'
import { REPORT_PATH, reportSeoPage } from '../features/memes/seo.ts'
import { ReportForm } from '../features/memes/ui/report-form.tsx'
import { originFromMatches, pageHead } from '../features/seo/metadata.ts'
import { m } from '../paraglide/messages.js'
import { getLocale } from '../paraglide/runtime.js'

// 版权与肖像投诉页（design D9）：无需登录，预渲染；表单提交到 POST /api/reports/takedown
export const Route = createFileRoute('/report')({
  head: ({ matches }) => pageHead(reportSeoPage(getLocale()), originFromMatches(matches)),
  component: ReportPage,
})

function ReportPage() {
  return (
    <MarketingShell>
      <div className="mx-auto grid w-full max-w-3xl gap-8 px-4 py-8 md:px-8 md:py-12">
        <PageBreadcrumb trail={staticTrail(REPORT_PATH)} current={m.memes_report_title()} />
        <div className="grid gap-3">
          <h1 className="font-display text-poster-md uppercase md:text-poster">
            {m.memes_report_title()}
          </h1>
          <p className="text-heading text-muted-foreground">{m.memes_report_intro()}</p>
        </div>
        <ReportForm />
      </div>
    </MarketingShell>
  )
}
