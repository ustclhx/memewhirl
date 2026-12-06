import { readFileSync } from 'node:fs'
import { cn } from '@memewhirl/ui'
import { describe, expect, it } from 'vitest'

// brand.css 新增的字号 token（--text-<名>）在 cn() 里默认会被当成文字颜色，和颜色类合并时互相覆盖。
// 每个字号都必须登记到 packages/ui/src/lib/utils.ts 的 font-size 组。
const brand = readFileSync(new URL('./brand.css', import.meta.url), 'utf8')
const sizes = [...brand.matchAll(/^\s*--text-([a-z0-9-]+):/gm)]
  .map((match) => match[1])
  .filter((name): name is string => Boolean(name) && !name?.includes('--'))

describe('品牌字号 token', () => {
  it('brand.css 里有字号', () => {
    expect(sizes.length).toBeGreaterThan(0)
  })

  it.each(sizes)(
    'text-%s 与文字颜色合并后两者都保留（否则登记到 packages/ui/src/lib/utils.ts 的 font-size 组）',
    (name) => {
      const merged = cn(`text-${name}`, 'text-stage-foreground').split(' ')
      expect(merged).toContain(`text-${name}`)
      expect(merged).toContain('text-stage-foreground')
    },
  )
})
