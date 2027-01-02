import { describe, expect, it } from 'vitest'
import { imageAltErrors } from './check-image-alt.mjs'

const decorative = [{ src: /^\/icons\//, reason: '夹具' }]
const errors = (html: string) => imageAltErrors('p.html', html, decorative)

describe('预渲染页图片替代文字', () => {
  it('缺少属性或为空都失败，并指出页面与图片', () => {
    for (const tag of [
      '<img src="/a.jpg">',
      '<img src="/a.jpg" alt=""/>',
      '<img src="/a.jpg" alt>',
    ]) {
      expect(errors(tag), tag).toHaveLength(1)
      expect(errors(tag)[0]).toContain('p.html')
      expect(errors(tag)[0]).toContain('/a.jpg')
    }
    expect(errors('<img data-alt="x" src="/a.jpg">')).toHaveLength(1)
  })

  it('有描述、已登记的装饰图、脚本里的文字不报', () => {
    expect(errors('<img alt="A > B" src="/a.jpg"/>')).toEqual([])
    expect(errors('<img alt="" src="/icons/a.svg"/>')).toEqual([])
    expect(errors('<script>"<img src=x>"</script>')).toEqual([])
  })

  it('登记的装饰图也不能漏写 alt 属性', () => {
    expect(errors('<img src="/icons/a.svg">')).toHaveLength(1)
  })
})
