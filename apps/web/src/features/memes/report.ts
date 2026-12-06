/**
 * 投诉表单的前端校验，与投诉接口（features/reports/http.ts）的规则一致：
 * 类型必选；链接与说明至少填一个，链接须是 http(s) 完整地址；邮箱有效；必须勾选声明。
 */
export const REPORT_CATEGORIES = [
  'copyright',
  'likeness',
  'adult_or_minor',
  'humiliating',
  'other',
] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

/** 运营处理投诉与滥用的邮箱（条款与隐私政策同一地址） */
export const ABUSE_EMAIL = 'abuse@memewhirl.com'

export interface ReportDraft {
  readonly category: ReportCategory | ''
  readonly targetUrl: string
  readonly description: string
  readonly contactEmail: string
  readonly declaration: boolean
}

export type ReportErrors = Partial<
  Record<'category' | 'target' | 'targetUrl' | 'contactEmail' | 'declaration', true>
>

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function validateReport(draft: ReportDraft): ReportErrors {
  const errors: ReportErrors = {}
  const url = draft.targetUrl.trim()
  if (!draft.category) errors.category = true
  if (!url && !draft.description.trim()) errors.target = true
  if (url && (url.length > 2048 || !isHttpUrl(url))) errors.targetUrl = true
  const email = draft.contactEmail.trim()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.contactEmail = true
  if (!draft.declaration) errors.declaration = true
  return errors
}

/** 发给投诉接口的请求体：空字段不传（接口为严格对象，链接与说明可选） */
export function reportBody(draft: ReportDraft) {
  const url = draft.targetUrl.trim()
  const description = draft.description.trim()
  return {
    category: draft.category,
    ...(url ? { targetUrl: url } : {}),
    ...(description ? { description } : {}),
    contactEmail: draft.contactEmail.trim(),
    declaration: draft.declaration,
  }
}
