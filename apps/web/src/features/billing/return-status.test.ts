import { describe, expect, it } from 'vitest'
import { RETURN_SLOW_MS, returnStatus } from './return-status.ts'

const opened = Date.parse('2026-12-07T05:40:30Z')

describe('returnStatus', () => {
  it('reports a payment recorded just before or after the page opened as received', () => {
    expect(returnStatus([{ paidAt: '2026-12-07T05:40:10Z' }], opened, opened)).toBe('received')
    expect(returnStatus([{ paidAt: new Date(opened + 5_000) }], opened, opened + 6_000)).toBe(
      'received',
    )
  })

  it('ignores old payments and turns slow instead of waiting forever', () => {
    const old = [{ paidAt: '2026-11-01T00:00:00Z' }]
    expect(returnStatus(old, opened, opened + 1_000)).toBe('checking')
    expect(returnStatus(old, opened, opened + RETURN_SLOW_MS)).toBe('slow')
    expect(returnStatus([], opened, opened + RETURN_SLOW_MS + 1)).toBe('slow')
  })
})
