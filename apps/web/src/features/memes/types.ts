// 梗配置的类型（openspec add-meme-generator-v1 design D1）。
// 公开部分进浏览器；模型与固定参数仅供服务器使用。

/** 梗 id：小写字母、数字、连字符，上线后不改（任务表 meme_id 引用它） */
export type MemeId = string

export interface MemePublic {
  readonly id: MemeId
  /** 落地页路径（不含斜杠），如 ai-dance-generator */
  readonly slug: string
  readonly name: string
  /** 展示用积分；与该模型后台定价一致，由上线核对保证 */
  readonly credits: number
  readonly card: { readonly line: string; readonly image: string }
  readonly landing: {
    readonly title: string
    readonly h1: readonly [string, string]
    readonly intro: string
    readonly faq: readonly { readonly q: string; readonly a: string }[]
  }
  /** public/ 下的路径；示例视频必须无音轨 */
  readonly example: {
    readonly video: string
    readonly poster: string
    readonly width: number
    readonly height: number
  }
  /** 构建期分享图字段：标签、两行标题（每行不超过 9 个字母）、一句话、配图 */
  readonly og: {
    readonly tag: string
    readonly title: readonly [string, string]
    readonly line: string
    readonly image: string
  }
}

export interface MemeServer {
  /** ai_model.key；预发登记为 mock，生产登记为真实服务商 */
  readonly modelKey: string
  /** 原生参数，覆盖模型默认值；时长、分辨率、声音一般在模型登记时锁定，这里通常为空 */
  readonly fixedParams: Readonly<Record<string, string | number | boolean>>
}
