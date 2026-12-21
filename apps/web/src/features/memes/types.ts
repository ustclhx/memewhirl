// 梗配置的类型（openspec add-meme-generator-v1 design D1）。
// 公开部分进浏览器；模型与固定参数仅供服务器使用。

/** 梗 id：小写字母、数字、连字符，上线后不改（任务表 meme_id 引用它） */
export type MemeId = string

interface MemeBase {
  readonly id: MemeId
  readonly name: string
  /** 展示用积分；与该模型后台定价一致，由上线核对保证 */
  readonly credits: number
  readonly card: { readonly line: string; readonly image: string }
  /** public/ 下的路径；示例视频必须无音轨 */
  readonly example: {
    readonly video: string
    readonly poster: string
    readonly width: number
    readonly height: number
  }
}

/** 有自己落地页的梗：进站点地图、预渲染、导航、分享图与落地页「More memes」 */
export interface LandingMeme extends MemeBase {
  /** 落地页路径（不含斜杠），如 ai-dance-generator */
  readonly slug: string
  readonly landing: {
    readonly title: string
    readonly h1: readonly [string, string]
    readonly intro: string
    /**
     * 元描述；缺省用 intro（首屏导语）。元描述要单独调整、又不能动首屏时填写。
     * 与 title、intro 一样写在配置里而不走消息键：分享图与站点地图的构建插件在 Vite 加载配置时就读梗配置，
     * 那时消息模块（src/paraglide，构建中由插件生成）还不存在
     */
    readonly description?: string
    /**
     * 落地页正文（本配置与 guides.ts）最后一次实质修改的日期，站点地图输出为 lastmod；
     * 改正文时一并更新，发版的 IndexNow 增量据此提交
     */
    readonly updatedAt: string
    readonly faq: readonly { readonly q: string; readonly a: string }[]
  }
  /** 生成页大标题；缺省用 landing.title（落地页标题为搜索词写得长时，生成页用短标题） */
  readonly createTitle?: string
  /** 构建期分享图字段：标签、两行标题（每行不超过 9 个字母）、一句话、配图 */
  readonly og: {
    readonly tag: string
    readonly title: readonly [string, string]
    readonly line: string
    readonly image: string
  }
  readonly host?: never
}

/**
 * 没有自己落地页的预置动作：显示在宿主梗落地页的一个区块里（锚点 #<id>），
 * 首页卡片与分享链接指向该区块。以后要开独立页时，去掉 host、补 slug/landing/og 即可。
 */
export interface HostedMeme extends MemeBase {
  /** 宿主梗 id，必须是有落地页的梗 */
  readonly host: MemeId
  /** 生成页标题；宿主页区块标题用 name */
  readonly title: string
  /** 宿主页区块里的导语 */
  readonly intro: string
  readonly slug?: never
  readonly landing?: never
  readonly og?: never
}

export type MemePublic = LandingMeme | HostedMeme

export interface MemeServer {
  /** ai_model.key；预发登记为 mock，生产登记为真实服务商 */
  readonly modelKey: string
  /** 原生参数，覆盖模型默认值；时长、分辨率、声音一般在模型登记时锁定，这里通常为空 */
  readonly fixedParams: Readonly<Record<string, string | number | boolean>>
}
