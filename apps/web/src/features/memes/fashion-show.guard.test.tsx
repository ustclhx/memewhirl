import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CREDIT_PACKS } from '@memewhirl/billing'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { m } from '../../paraglide/messages.js'
import { templateConfig } from '../../server/template-config.ts'
import { findBrands } from '../../testing/brand-hits.ts'
import { staticTrail } from '../marketing/page-links.tsx'
import { withMessageDescription } from '../seo/descriptions.ts'
import { pageHead } from '../seo/metadata.ts'
import { mainLabel } from '../seo/page-links.ts'
import { breadcrumbListData, faqData } from '../seo/structured-data.ts'
import { landingMemes, memes } from './config.ts'
import { loadMemeContent } from './content.ts'
import { memeFaq } from './faq.ts'
import { memeSeoPage } from './seo.ts'
import type { MemePublic } from './types.ts'
import { CreateForm } from './ui/create-view.tsx'
import { MemeLanding } from './ui/landing.tsx'

// 时装秀梗的守卫：看得到、搜得到的文字与地址里不出现时装周、杂志、颁奖礼、奢牌或时装屋的名称；
// 问答里的积分说法与积分包的实际数额一致。

const app = fileURLToPath(new URL('../../..', import.meta.url))
const root = join(app, '../..')

const EVENTS_AND_LABELS = [
  'fashion week',
  'met gala',
  'cannes',
  'oscars?',
  'academy awards?',
  'golden globes?',
  'grammys?',
  'emmys?',
  'vogue',
  'elle',
  'gq',
  'bazaar',
  'vanity fair',
  'cosmopolitan',
  'chanel',
  'dior',
  'gucci',
  'prada',
  'miu miu',
  'versace',
  'balenciaga',
  'hermes',
  'louis vuitton',
  'lvmh',
  'givenchy',
  'valentino',
  'fendi',
  'burberry',
  'saint laurent',
  'ysl',
  'armani',
  'dolce',
  'gabbana',
  'mcqueen',
  'celine',
  'loewe',
  'bottega',
  'schiaparelli',
  'mugler',
  'balmain',
]
/** 只许在「与谁无关」的声明里出现 */
const DISCLAIMED = ['tiktok', 'capcut']

const meme = landingMemes.find((item) => item.id === 'fashion-show')
if (!meme) throw new Error('缺少 Fashion Show')
const content = await loadMemeContent(meme.id)

const disclaimer = [
  m.memes_faq_fashion_show_affiliation_q(),
  m.memes_faq_fashion_show_affiliation_a(),
]

/** 访客看到或搜索引擎读到的文字：消息、梗配置、渲染出的页面（含替代文本）、head、结构化数据、素材文件名、作品名与首页产品卡 */
function renderedFields(): Record<string, string> {
  if (!meme) return {}
  const fields: Record<string, string> = { config: JSON.stringify(meme) }
  const messages = JSON.parse(readFileSync(join(app, 'messages/en/memes.json'), 'utf8'))
  for (const [key, value] of Object.entries(messages))
    if (key.includes('fashion_show')) fields[`messages.${key}`] = String(value)
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  fields.page = renderToString(
    <RouterContextProvider router={router}>
      <MemeLanding meme={meme} content={content} />
    </RouterContextProvider>,
  )
  const page = withMessageDescription(memeSeoPage(meme, 'en'))
  const origin = 'https://example.com'
  fields.head = JSON.stringify(
    pageHead(page, origin, [
      breadcrumbListData(staticTrail(page.path, 'en'), mainLabel(page), origin, 'en'),
      faqData(memeFaq(meme, content)),
    ]),
  )
  fields.files = readdirSync(join(app, 'public/memes/fashion-show')).join(' ')
  for (const locale of ['en', 'zh'])
    fields[`plugin.${locale}`] = JSON.parse(
      readFileSync(join(root, `plugins/media/messages/${locale}/ai-media-tasks.json`), 'utf8'),
    )['media_meme_fashion-show']
  fields.products = JSON.stringify(
    templateConfig.marketing.products.filter((item) =>
      item.primary?.href.endsWith('meme=fashion-show'),
    ),
  )
  return fields
}

function renderForm(selected: MemePublic): string {
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
  const noop = () => {}
  return renderToString(
    <RouterContextProvider router={router}>
      <CreateForm
        memes={memes}
        meme={selected}
        onSelectMeme={noop}
        upload={{ kind: 'empty' }}
        onFile={noop}
        signInHref={null}
        rights={false}
        onRights={noop}
        action={null}
        submitting={false}
        onGenerate={noop}
        error={null}
      />
    </RouterContextProvider>,
  )
}

describe('时装秀梗守卫', () => {
  it('文案、元数据、结构化数据、替代文本与文件名不含时装周、杂志、颁奖礼、奢牌或时装屋名称', () => {
    const fields = renderedFields()
    expect(fields.products).toContain('fashion-show')
    expect(
      findBrands(fields, EVENTS_AND_LABELS),
      '改成通用说法，如 runway show、front row',
    ).toEqual([])
  })

  it('TikTok、CapCut 只出现在声明无关的那条问答里', () => {
    const outside = Object.fromEntries(
      Object.entries(renderedFields())
        .filter(([key]) => !key.startsWith('messages.memes_faq_fashion_show_affiliation_'))
        .map(([key, value]) => [
          key,
          disclaimer.reduce((text, sentence) => text.replaceAll(sentence, ''), value),
        ]),
    )
    expect(findBrands(outside, DISCLAIMED), '平台名只写在 affiliation 问答里').toEqual([])
  })

  it('查词能拦住大小写、附加符号与地址写法，不误伤普通词', () => {
    expect(findBrands({ a: 'VOGUE', b: 'Hermès', c: '/met-gala-ai' }, EVENTS_AND_LABELS)).toEqual([
      'a: vogue',
      'b: hermes',
      'c: met gala',
    ])
    expect(findBrands({ d: 'fashion show, excellent, Oscar' }, ['vogue', 'elle'])).toEqual([])
  })

  it('真人照只收本人：落地页不出现通用的人物问答，生成页显示专用确认；其他梗不变', () => {
    // 四个梗都有的那条「可以用别人照片」问答，本梗的页面与 FAQPage 里都不许有
    const [first, ...rest] = landingMemes.filter((item) => item.id !== meme.id)
    const shared = first?.landing.faq.find((item) =>
      rest.every((other) => other.landing.faq.some((entry) => entry.a === item.a)),
    )?.a
    if (!shared) throw new Error('缺少通用人物问答')
    const fields = renderedFields()
    for (const text of [fields.page, fields.head]) expect(text).not.toContain(shared)
    expect(fields.page).toContain(m.memes_faq_fashion_show_people_a())

    for (const item of memes) {
      const html = renderForm(item)
      const self = item.id === meme.id
      expect(html.includes(m.memes_rights_self()), item.id).toBe(self)
      expect(html.includes(m.memes_rights()), item.id).toBe(!self)
    }
  })

  it('问答里的条数按积分包算得出来，导语写的积分与配置一致', () => {
    const answer = m.memes_faq_fashion_show_credits_a()
    expect(answer).toContain(`${meme.credits} credits`)
    expect(meme.landing.intro).toContain(`${meme.credits} credits`)
    for (const { credits } of CREDIT_PACKS) {
      expect(answer).toContain(String(credits))
      expect(answer).toMatch(new RegExp(`\\b${Math.floor(credits / meme.credits)}\\b`))
    }
  })
})
