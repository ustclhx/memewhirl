// @vitest-environment happy-dom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pricingFaqItems } from './pricing-faq.ts'
import { PricingFaq } from './pricing-page.tsx'
import { useConfirmedRule } from './pricing-rule.ts'

// 定价页首读排队规则超时（null）后，浏览器补读：可见常见问题与 FAQPage 结构化数据必须一直是同一份问答

const readRule = vi.hoisted(() => vi.fn())
vi.mock('../memes/queue-rule.functions.ts', () => ({ getPublicFreeLaneRule: readRule }))

function Page() {
  const rule = useConfirmedRule(null)
  return <PricingFaq freeLaneRule={rule} />
}

function faqOf(container: HTMLElement) {
  const script = container.querySelector('script[type="application/ld+json"]')
  const data = JSON.parse(script?.textContent ?? '{}') as {
    '@type': string
    mainEntity: { name: string; acceptedAnswer: { text: string } }[]
  }
  expect(data['@type']).toBe('FAQPage')
  return {
    structured: data.mainEntity.map((item) => ({ q: item.name, a: item.acceptedAnswer.text })),
    visible: [...container.querySelectorAll('details')].map((item) => ({
      q: item.querySelector('summary')?.textContent ?? '',
      a: item.querySelector('p')?.textContent ?? '',
    })),
  }
}

afterEach(() => {
  cleanup()
  readRule.mockReset()
})

describe('定价页常见问题与 FAQPage', () => {
  it('首读超时、补读确认规则后，两边同时多出排队一问且逐条一致', async () => {
    let resolve: (rule: string) => void = () => {}
    readRule.mockReturnValue(new Promise((done) => (resolve = done)))
    const { container } = render(<Page />)
    const before = faqOf(container)
    expect(before.visible).toHaveLength(pricingFaqItems(null).length)
    expect(before.structured).toEqual(before.visible)

    resolve('has_valid_payment')
    const expected = pricingFaqItems('has_valid_payment').map(({ q, a }) => ({ q, a }))
    await waitFor(() => expect(faqOf(container).visible).toEqual(expected))
    expect(faqOf(container).structured).toEqual(expected)
  })

  it('补读失败时两边都不列排队这一问', async () => {
    readRule.mockRejectedValue(new Error('timeout'))
    const { container } = render(<Page />)
    await waitFor(() => expect(readRule).toHaveBeenCalled())
    const expected = pricingFaqItems(null).map(({ q, a }) => ({ q, a }))
    const after = faqOf(container)
    expect(after.visible).toEqual(expected)
    expect(after.structured).toEqual(expected)
  })
})
