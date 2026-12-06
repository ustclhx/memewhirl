import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { templateConfig } from '../../server/template-config.ts'
import { RefundSection } from './refund-section.tsx'

vi.mock('@tanstack/react-router', () => ({ useRouter: () => ({ invalidate: async () => {} }) }))
vi.mock('./refund.functions.ts', () => ({ requestCustomerRefund: vi.fn() }))

const payment = {
  id: 'pay_1',
  provider: 'stripe' as const,
  amount: 499,
  currency: 'USD',
  paidAt: new Date('2026-12-01T00:00:00Z'),
  remainingRefundable: 499,
}
const page = (canSubmit: boolean) => ({
  contactEmail: 'buyer@example.com',
  windowDays: 14,
  canSubmit,
  payments: [payment],
})
// 静态渲染会把撇号转义成 &#x27;
const text = (value: string) => value.replaceAll("'", '&#x27;')
const render = (canSubmit: boolean) =>
  renderToStaticMarkup(
    <RefundSection slug="u-test" page={page(canSubmit)} readOnly={false} pendingPayments={[]} />,
  )

// 收款关闭（支付未配置或配置无效）时服务端退款提交一律 503：入口先关掉并说明原因，退款规则照常显示
describe('退款申请入口按收款是否可用开放', () => {
  it('收款关闭：说明仍在，显示暂不可申请，没有表单和提交按钮', () => {
    const html = render(false)
    expect(html).toContain(text(m.refund_section_window({ days: 14 })))
    expect(html).toContain(m.refund_section_unavailable({ email: templateConfig.app.supportEmail }))
    expect(html).not.toContain('<form')
    expect(html).not.toContain(m.refund_section_submit())
    expect(html).not.toContain(m.refund_section_none())
  })

  it('收款可用：照常显示申请表单', () => {
    const html = render(true)
    expect(html).toContain('<form')
    expect(html).toContain(m.refund_section_submit())
    expect(html).not.toContain(
      m.refund_section_unavailable({ email: templateConfig.app.supportEmail }),
    )
  })
})
