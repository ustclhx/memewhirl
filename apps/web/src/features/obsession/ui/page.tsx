import { m } from '../../../paraglide/messages.js'
import { PageBreadcrumb, staticTrail } from '../../marketing/page-links.tsx'
import { pageContainer } from '../../memes/ui/container.ts'
import { FaqList, GuideSection, NumberedSteps } from '../../memes/ui/guide.tsx'
import { JsonLd } from '../../seo/json-ld.tsx'
import { faqData } from '../../seo/structured-data.ts'
import { obsessionFaq } from '../faq.ts'
import { OBSESSION_PATH } from '../seo.ts'
import { Studio } from './studio.tsx'

/**
 * 免费滑块动画页（openspec add-obsession-animation）：首屏唯一 h1、一句说明与滑块器，
 * 首屏以下是做法、玩法、气泡、结尾、格式、配乐、用法与常见问题。正文不依赖脚本即可读到。
 */
export function ObsessionPage() {
  const faq = obsessionFaq()
  return (
    <>
      <section className="pt-4 pb-12 md:pt-6">
        <div className={`${pageContainer} grid gap-4 md:gap-6`}>
          {/* 手机首屏要露出输入与保存：面包屑只给读屏与链接图，结构化数据照常输出 */}
          <PageBreadcrumb
            trail={staticTrail(OBSESSION_PATH)}
            current={m.obsession_breadcrumb()}
            className="max-md:sr-only"
          />
          <div className="grid gap-2 md:gap-3">
            <h1 className="font-display text-poster-md uppercase md:text-poster">
              {m.obsession_h1()}
            </h1>
            <p className="max-w-3xl text-body text-muted-foreground md:text-subtitle">
              {m.obsession_lead()}
            </p>
          </div>
          <Studio />
        </div>
      </section>
      <GuideSection
        id="how-to"
        title={m.obsession_guide_heading()}
        intro={m.obsession_guide_intro()}
        className="pt-12"
      >
        <div className="grid gap-12">
          <div className="grid gap-6">
            <h3 className="font-bold text-heading">{m.obsession_guide_steps_heading()}</h3>
            <NumberedSteps
              steps={[
                m.obsession_guide_step_1(),
                m.obsession_guide_step_2(),
                m.obsession_guide_step_3(),
                m.obsession_guide_step_4(),
                m.obsession_guide_step_5(),
              ].map((text) => ({ text }))}
            />
          </div>
          <Prose
            title={m.obsession_guide_modes_heading()}
            paragraphs={[m.obsession_guide_modes_character(), m.obsession_guide_modes_eyes()]}
          />
          <Prose
            title={m.obsession_guide_bubble_heading()}
            paragraphs={[m.obsession_guide_bubble_body_1(), m.obsession_guide_bubble_body_2()]}
          />
          <Prose
            title={m.obsession_guide_timing_heading()}
            paragraphs={[m.obsession_guide_timing_body()]}
          />
          <Prose
            title={m.obsession_guide_format_heading()}
            paragraphs={[m.obsession_guide_format_body_1(), m.obsession_guide_format_body_2()]}
          />
          <Prose
            title={m.obsession_guide_sound_heading()}
            paragraphs={[m.obsession_guide_sound_body()]}
          />
          <Prose
            title={m.obsession_guide_uses_heading()}
            paragraphs={[m.obsession_guide_uses_body()]}
          />
        </div>
      </GuideSection>
      <GuideSection id="faq" title={m.obsession_faq_heading()} className="py-16 md:pb-24">
        <FaqList items={faq} />
        {/* 常见问题结构化数据随正文输出：写在路由 head 会把这些文案打进所有页面都下载的路由树 */}
        <JsonLd data={faqData(faq)} />
      </GuideSection>
    </>
  )
}

function Prose({ title, paragraphs }: { title: string; paragraphs: readonly string[] }) {
  return (
    <div className="grid max-w-3xl gap-3">
      <h3 className="font-bold text-heading">{title}</h3>
      {paragraphs.map((paragraph) => (
        <p key={paragraph} className="text-body text-muted-foreground">
          {paragraph}
        </p>
      ))}
    </div>
  )
}
