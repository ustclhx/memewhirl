import { describe, expect, it } from 'vitest'
import { localizeContentLinks } from './content-links.ts'

const i18n = { locales: ['en', 'zh'], defaultLocale: 'en' }
const html = [
  '<a href="/pricing">a</a>',
  '<a title="t" href="/legal/refund#review">b</a>',
  '<a href="/report?x=1">c</a>',
  '<a href="/">d</a>',
  '<a href="/app/x/studio">e</a>',
  '<a href="/Account">f</a>',
  '<a href="/zh/blog">g</a>',
  '<a href="https://other.example/pricing">h</a>',
  '<a href="//cdn.example/x">i</a>',
].join('')

describe('localizeContentLinks', () => {
  it('非默认语言加前缀；应用区、已带语言前缀、外站与协议相对地址不变', () => {
    expect(localizeContentLinks(html, 'zh', i18n)).toBe(
      [
        '<a href="/zh/pricing">a</a>',
        '<a title="t" href="/zh/legal/refund#review">b</a>',
        '<a href="/zh/report?x=1">c</a>',
        '<a href="/zh">d</a>',
        '<a href="/app/x/studio">e</a>',
        '<a href="/Account">f</a>',
        '<a href="/zh/blog">g</a>',
        '<a href="https://other.example/pricing">h</a>',
        '<a href="//cdn.example/x">i</a>',
      ].join(''),
    )
  })

  it('默认语言不加前缀；中文为默认语言时中文页也不加', () => {
    expect(localizeContentLinks(html, 'en', i18n)).toBe(html)
    expect(localizeContentLinks(html, 'zh', { locales: ['zh'], defaultLocale: 'zh' })).toBe(html)
  })
})
