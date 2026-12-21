// 页面正文里的结构化数据：内容取决于水合后才确认的状态时，和可见内容放在同一个组件里，
// 两者总是同一份数据（路由 head 只拿得到首读结果）。转义与 pageHead 的结构化数据一致。
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: 结构化数据是自己生成的 JSON，已转义 <，不含外部 HTML
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  )
}
