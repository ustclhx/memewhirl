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
const page = (canSubmit: boolean, payments = [payment]) => ({
  contactEmail: 'buyer@example.com',
  windowDays: 14,
  canSubmit,
  payments,
})
// 静态渲染会把撇号转义成 &#x27;
const text = (value: string) => value.replaceAll("'", '&#x27;')
const email = templateConfig.app.supportEmail
// 暂停提示按客服邮箱拆开渲染，邮箱是可点击的 mailto 链接
const unavailable = (html: string) => {
  const [before = '', after = ''] = m.refund_section_unavailable({ email }).split(email)
  return (
    html.includes(text(before)) &&
    html.includes(`href="mailto:${email}"`) &&
    html.includes(text(after))
  )
}
const render = (canSubmit: boolean, payments = [payment]) =>
  renderToStaticMarkup(
    <RefundSection
      slug="u-test"
      page={page(canSubmit, payments)}
      readOnly={false}
      pendingPayments={[]}
    />,
  )

// 收款关闭（支付未配置或配置无效）时服务端退款提交一律 503：入口先关掉并说明原因，退款规则照常显示
describe('退款申请入口按收款是否可用开放', () => {
  it('收款关闭：说明仍在，显示暂不可申请，没有表单和提交按钮', () => {
    const html = render(false)
    expect(html).not.toContain(text(m.refund_section_contact_note()))
    expect(html).toContain(text(m.refund_section_window({ days: 14 })))
    expect(unavailable(html)).toBe(true)
    expect(html).not.toContain('<form')
    expect(html).not.toContain(m.refund_section_submit())
    expect(html).not.toContain(m.refund_section_none())
  })

  it('收款关闭且还没有可退款付款：同样显示暂不可在线申请和客服邮箱，不说「没有可退款付款」', () => {
    const html = render(false, [])
    expect(html).toContain(text(m.refund_section_window({ days: 14 })))
    expect(unavailable(html)).toBe(true)
    expect(html).not.toContain('<form')
    expect(html).not.toContain(m.refund_section_none())
  })

  it('收款可用但没有可退款付款：说明没有可申请的付款，不显示暂停提示', () => {
    const html = render(true, [])
    expect(html).toContain(m.refund_section_none())
    expect(unavailable(html)).toBe(false)
    expect(html).not.toContain('mailto:')
  })

  it('收款可用：照常显示申请表单', () => {
    const html = render(true)
    expect(html).toContain('<form')
    expect(html).toContain(m.refund_section_submit())
    expect(unavailable(html)).toBe(false)
    expect(html).not.toContain('mailto:')
  })
})
