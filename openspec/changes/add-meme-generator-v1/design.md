## Context

合成方案与拍板：私有验收记录中的合成方案。照片政策以私有总体方案的定稿为准。视觉规格：设计师的私有规格稿（含末尾修订与结果页分享一节）。媒体提交复用 `plugins/media/src/web/media-tasks.ts` 的 `submitWorkspaceMedia`（`prepareParams`、`validateInputFile` 钩子，`userPrompt` 与真实参数分开存）；标准参数见 `packages/ai/src/media/standard.ts`（`prompt`、`duration`、`resolution`、`aspect_ratio`、`image` 等）。

## Goals / Non-Goals

Goals：梗只靠配置上新；生成参数全由服务器决定；免费真实排队、两道闸、上传审核、24 小时删图、无声锁定、投诉工单；预发不调任何外部模型和支付。
Non-Goals：照参考视频跳舞（第一版不做参考视频输入）、名人和公众人物、音频、订阅、多语言、公开画廊。

## Decisions

### D1 梗配置文件与类型（接口定死）
`apps/web/src/features/memes/types.ts`：
```ts
export type MemeId = string // 小写字母、数字、连字符，稳定不改
export interface MemePublic {
  id: MemeId
  slug: string            // 落地页路径，不含斜杠，如 'ai-dance-generator'
  name: string            // 'Dance'
  credits: number         // 展示用；与该模型后台定价一致，由测试和上线核对保证
  card: { line: string; image: string }          // 首页卡片一句话、卡片图（public/ 下路径）
  landing: { title: string; h1: [string, string]; intro: string; faq: { q: string; a: string }[] }
  example: { video: string; poster: string }      // public/ 下路径，必须无音轨
  og: { tag: string; title: [string, string]; line: string; image: string }
}
export interface MemeServer {
  modelKey: string                                  // ai_model.key
  fixedParams: Record<string, string | number | boolean>  // 原生参数，覆盖模型默认值；通常为空
}
```
`config.ts` 导出 `memes: readonly MemePublic[]`（顺序即展示顺序）；`server-config.server.ts` 导出 `memeServerConfig: Record<MemeId, MemeServer>`。TanStack Start 禁止客户端导入 `*.server.ts`。隐藏提示词由各环境单独配置，仅 web 在提交生成时从 `MEME_PROMPTS` 读取。其值为 JSON 对象，键为梗 id，值为非空提示词字符串。jobs 使用提交时保存的任务参数。构建产物检查使用测试提示词。测试：两份 id 一一对应、id/slug 唯一、文件存在、分享图标题行数为 2；模型键非空；`fixedParams` 不得含开启声音的字段（`generate_audio|audio|with_audio|enable_audio|sound` 为真即失败）。上线核对：每个模型键在后台登记为视频模型、声音字段锁为关闭、展示积分与后台定价一致（任务 6.3）。

梗用的模型在后台登记时把时长、分辨率、声音等字段锁成单一取值（`enum` 只有一个值），所以 `fixedParams` 一般为空；同一 `modelKey` 在预发登记为 mock、生产登记为真实服务商，梗配置不随环境变。

### D0 第一版只有梗生成一个入口
模板原有的生成入口第一版全部在服务端关闭（返回 404），页面入口隐藏：应用区通用媒体新建页与 `POST /api/ai/tasks`、Studio 创作页的提交（自由提示词）、公开 API 的任务提交（`features.publicApi` 已关）。作品页（我的作品）、下载与删除保留。用户上传只接受图片（JPEG/PNG/WebP），不接受视频、音频；所以没有用户输入文字（包括名人姓名）、参考视频或音频进入模型的路径；用户文件名不进入生成提示词，投诉描述不用于生成。验收覆盖每个旧入口返回 404、上传视频或音频被拒。

### D2 生成与查询接口（Server Function，接口定死）
- `submitMeme({ memeId, fileId, rightsConfirmed: true })` → `{ taskId: string, lane: 'free' | 'paid' }`。工作区取当前用户个人空间。web 读取该梗的提示词，与 `MemeServer` 的固定参数和上传图片一起组成模型输入：`{ ...fixedParams, prompt, [图片字段]: fileId }`，图片字段取模型 schema 中 `x-standard.param === 'image'` 的字段（预发 mock 模型与生产真实模型字段名不同也能用同一份梗配置）；`userPrompt` 存 `meme:<id>`。请求对象用 strict schema，多字段即 400。
- 所有面向用户的任务查询（新的 `getMemeTask`，以及模板原有的任务列表、任务详情、作品列表）对梗任务只返回允许展示的字段：状态、梗 id、当前任务的输入图、结果文件、错误码；不返回 `input.params`、提示词、模型键。常规媒体任务的原有返回不变。
- `getMemeTask({ taskId })` → `{ status: 'queued'|'running'|'succeeded'|'failed'|'canceled', memeId, aheadCount: number | null, etaSeconds: number | null, picture: { fileId, url } | null, video: { fileId, downloadUrl, posterUrl? } | null, error: { code, refunded: boolean } | null }`。`picture` 只在排队、生成中返回任务绑定、归属已核对且可读取的上传图的鉴权文件地址；不可读时舞台只显示进度。`aheadCount` 只对排队中的免费任务给数字，其他为 null；`etaSeconds` 没有可靠估计时为 null（页面不写秒数）。
- `acceptTerms({ version, fileId, rightsConfirmed: true })` → `{ acceptedAt }`；`submitMeme` 要求当前用户、上传文件和当前 `MEME_TERMS_VERSION` 均匹配。条款升级到 v2，服务端在上传声明中要求显式授权和当前条款版本，把该文件及确认记录一并提交后才返回上传地址；恢复文件的 acceptTerms 仅读回已存在的确认时间，重复请求幂等。换图、旧版本或仅有账号级同意都不能代替该文件的授权。此前完成旧审核的文件须重新上传，不能事后补签。缺少确认记录时返回 `TERMS_NOT_ACCEPTED`。
- 错误码（AppError，状态码）：`MEME_UNKNOWN` 404、`MEME_UNAVAILABLE` 503（所选梗缺少可用提示词，页面显示「This meme isn't available right now. No credits were used. Try another meme or try again later.」）、`RIGHTS_NOT_CONFIRMED` 400、`TERMS_NOT_ACCEPTED` 409、`UPLOAD_BLOCKED` 422（提示上传被拦截的原因）、`UPLOAD_NOT_REVIEWED` 409、`FREE_DISABLED` 403、`FREE_LIMIT_SITE` 429、`FREE_LIMIT_NETWORK` 429、`MODERATION_COOLDOWN` 429、`INSUFFICIENT_CREDITS` 402（沿用）、`GENERATION_CLOSED` 503（部署开关 `MEME_GENERATION` 生产不为 `open` 时生成提交与图片上传在任何副作用之前拒收，jobs 不排出梗队列、不执行媒体任务，见 docs/runbooks/production-neon.md §1c）。

### D3 排队
`ai_task` 加 `priority text not null default 'paid' check in ('paid','free')`（已有行按 paid，不影响现有任务）、`meme_id text null`、部分索引 `(created_at, id) where status='queued' and priority='free'`。提交事务内按运行时设置 `meme.freeLaneRule` 判定 lane。默认 `has_valid_payment`（主人 12-04 定）：「这个人有没有有效付款」：只要有过一笔成功入账、且没有被全额退款或拒付的购买，之后的生成都走优先队，哪怕这次只用赠送或每日免费的积分；一笔有效付款都没有的走免费队（多笔中退掉一笔仍算付过）。备选 `no_purchased_credits_in_hold`：看本次预扣分配是否含 `source='purchase'` 的批次。有效付款以计费模块的付款记录为准：状态成功，且未全额退款、未拒付。测试各一条：付过款、全额退款后、拒付后、多笔退一笔。free 且免费通道运行数 ≥ `meme.freeConcurrency`（默认 2）时不启动 Workflow、保持 queued。唤醒：任务终态时投递 `meme.queue.drain` 事件，消费者用 `FOR UPDATE SKIP LOCKED` 取最早的 free queued 启动；jobs Cron 每分钟兜底；排队超过 30 分钟未开始的按失败全额退。购买入账后的升级跟随当前规则：`has_valid_payment` 下，这笔有效付款让该用户所有排队中的 free 任务改为 paid 并启动；`no_purchased_credits_in_hold` 下，已经用赠送积分预扣的排队任务不因新付款升级（它们确实没用购买积分），之后新提交的任务才可能走优先队。唯一一笔付款被全额退款或拒付后，默认规则下该用户回到免费队。界面口径随规则：默认规则下价格页、常见问题和排队页写「买过任意一个积分包，以后都优先排队（全额退款或拒付的不算）」；切换到备选规则时三处同时改成「用购买的积分生成会优先排队」，由同一份文案配置按规则取值，测试覆盖两种规则下的显示与升级行为。

### D4 免费闸与注册去重
`free_generation_usage(day date, scope_key text, count int, primary key(day, scope_key))`，`scope_key` 为 `site` 或 `net:<hmac>`；提交事务内 `insert … on conflict do update set count=count+1 where count < limit returning`，无返回即超限。网络键：IPv4 /24、IPv6 /64，HMAC 密钥用 `BETTER_AUTH_SECRET` 派生。运行时设置：`meme.freeGenerationEnabled`（true）、`meme.freeDailySiteLimit`（200）、`meme.freeDailyNetworkLimit`（3）、`meme.signupBonusOverride`（空=按模板 15）。注册赠送加 `signup_bonus_ip_claim(net_hash, user_id, created_at)`，同一网络 30 天内超过 `meme.signupBonusPerNetwork`（默认 3）不发、不提示。

### D5 上传审核
用户选图后，在传输图片前勾选使用权并确认照片中的人是本人或均已同意用于视频。未勾选不能获取上传地址、送审或生成；完成上传的 HTTP 和 Server Function 均校验当前确认。`user_consent` 增加可空 `file_id`，历史账号条款行留空，按用户、版本和文件唯一，保留数据库生成的确认时间。照片删除后仍可核对授权记录，无需保存原图。模型判断内容，无法替照片中的人确认授权。

服务端在完成上传时核对 JPEG、PNG 或 WebP 文件头并审核内容。用户可使用本人或已同意的普通成年人的照片，以及有权使用的卡通、手绘和宠物图片。名人或公众人物、疑似未成年人、色情或裸露、私密影像均会被拦截。审核指令见密钥 MODERATION_PROMPT，判定规则见密钥 MODERATION_CONFIG。规则缺失、无效或结果拿不准就拦。审核服务不可用时提示稍后再试。

拦截后删除上传图片，保留审核记录供申诉与复核，不扣积分。用户可以换图或通过 `/report` 申诉。反复提交受限图片可能暂时无法上传或生成。生成只接受该用户已通过审核且有当前授权的图片。每次向模型发起新请求前重新核对实际输入与授权，缺少授权时结束任务并退回预扣积分。已受理的任务只查询结果。

预发使用测试图离线验收上传和生成流程。真实模型的审核效果另行验收，详见私有验收记录。

### D6 24 小时删图
扩展 `packages/storage/src/cleanup.ts`：`purpose='upload' and status='ready' and created_at < now() - 24h` 且不被 queued/running 任务引用；每轮上限、最早到期优先、时间防护按 `@memewhirl/shared/bulk-job`，登记 `docs/bulk-jobs.md`。

### D7 无声与服务商
后台保存视频模型时：schema 中名为 `generate_audio|audio|with_audio|enable_audio|sound` 的字段必须是 `enum: [false]` 或 `default:false` 且不可改；`providerModelId` 命中已知只出声的模型（kie `veo*`、fal `wan-2.5*`/`wan-2.6*` 带声档）拒绝。`template.config.ts` 的 `plugins.media.providers` 加 `kie`。Replicate 请求加 `User-Agent: MemeWhirl/1.0 (+https://memewhirl.com)`。

### D8 模拟生成与模拟收款
模拟生成（`MEDIA_MOCK`）、模拟审核（随 `MEDIA_MOCK`）、模拟收款（`BILLING_MOCK`）在 Web 和 Jobs 都先判构建时写入的部署标识（`@memewhirl/config` 的 `isProductionBuild()`，读 `__DEPLOY_ENV__`：web 由 vite define 取 `CLOUDFLARE_ENV`，jobs 由 wrangler 各环境 `define` 注入）：生产构建无条件关闭，运行时变量和可改的监控环境标签都改变不了。非生产构建再要求：开关为 `enabled`、构建时标识（`buildDeployEnv()`，即 `__DEPLOY_ENV__`）在白名单（`development`、`staging`、`smoke`），模拟收款另要求 `PAYMENT_MODE=test`；不读 `SENTRY_ENVIRONMENT`；模拟判断不得早于这些检查返回模拟服务商。`scripts/production/check-wrangler-envs.mjs` 把两者列入生产禁止变量。模拟媒体服务商 id `mock`：不发外部请求，等待 20–40 秒，输出 `apps/web/public/memes/<id>/example.mp4` 对应的预置无声视频（jobs 侧从 R2 `mock/<memeId>.mp4` 读取，预发部署时上传），走真实转存与结算；文件名约定词 `mock-fail` 触发失败。模拟收款服务商：站内模拟收银页「Simulate payment」，服务端签名构造事件，走与真实相同的入账、通知与排队升级链路。积分包目录改为 $4.99/100、$12.99/300、$29.99/750，无订阅。下架商品或停用价格后，目录停止提供该报价，已打开的待付款模拟订单在确认入账时同样拒绝；已付款订单可幂等重试。目录初始化和同步保留所有已有报价的启停状态。

### D9 画廊、Cookie、投诉
studio 配置加 `galleryEnabled`（默认 true，本项目 false）。关闭时服务端边界全部收紧：发布服务端函数拒绝（撤回仍允许）、画廊列表与单件作品页、做同款、公开媒体文件、画廊站点地图及分片都返回 404，robots 不列画廊站点地图，边缘缓存不对访客提供已缓存的作品页或媒体；作品页隐藏发布与可见性筛选。结果页的系统分享只发用户本机的视频文件或本梗页面链接，不生成公开链接。欧盟/欧洲经济区/英国按 `cf-ipcountry` 在 HTML 标记，`ensureFirstTouch` 读到标记即不写 Cookie。投诉：`POST /api/reports/takedown`（Turnstile、按网络每小时 10 次）写 `takedown_report`，经 `EVENTS_QUEUE` 发运营通知；后台列表与处理（adminAction + DataTable）。英文条款与举报回执共用同一份处置说明：色情、未成年人或私密影像在 24 小时内下架并封禁上传者账户，之后复核；版权或肖像在 24–48 小时内先下架再复核；同一账号累计 3 次有效投诉封号。结果页按 task 指向的实际作品和归属定位。对于 Other 中被误拦的图片申诉，可在原图已删时单独记录“误拦”、人工回信；申诉不计有效违规，不恢复原图，也不能替代涉及敏感内容或已下架作品的处置。

### D10 页面
首页、梗落地页（预渲染，CTA 到 `/create?meme=<id>`）、`/create`（未登录可看）、我的作品、购买积分、法律页、`/report`。舞台状态由 `getMemeTask` 驱动，轮询沿用 `pollMediaTask` 的退避。结果页分享按 SPEC 末尾一节：`navigator.canShare({ files })` 为真才发文件（mp4/H.264，≤ 50MB），否则「Copy page link」。梗落地页分享图构建期按设计师模板渲染，字体 Anton/Archivo 放 `public/fonts/share-card/`。所有界面文字合并前交 Gemini 4 Neon 复审。

### D12 语言、币种与界面文字
只英文、只美元；购买与结账只显示三档一次性积分包，没有订阅。定价页一次购买点击保留所选积分包，访客登录后继续到该包的结账流程。单人模式的顾客页面、导航与读屏文字用个人账号名称，旧邀请路由返回 404。界面文字：标题只说页面或区块是什么，不用又长又像 AI 写的解释性标题；所有界面文字合并前交 Gemini 4 Neon 复审，主控对照功能核实后采纳，记录写进合并请求；设计师看图时把这一条当检查项。

### D13 发版音轨核对
示例素材无音轨只算素材验收。发版前对生产启用的每个梗主模型和备用模型，各用真实生成一条（虚构或卡通输入），用 `ffprobe` 核对输出没有音频轨；有音轨的模型修正锁定参数或停用后才放行。

## Risks / Trade-offs
- 卡通图片也可能被误拦。上传被拦时，用户可在 `/report` 申诉。
- 排队唤醒漏掉 → 每分钟 Cron 兜底 + 30 分钟超时退分。
- 模拟开关误进生产 → 运行时环境判断 + 生产配置检查双重拦截。

## Migration Plan
照片授权复用 user_consent，旧行保留；扩展 content_moderation_log 的原因约束并更新冷却索引。迁移由协调者统一生成。预发部署后上传模拟示例视频到 R2 `mock/`，后台登记 mock 模型与三档积分包。

## Open Questions
- 真实服务商独立账号仍待主人决定。预发在此期间仅以测试图走模拟流程。

## 界面文字复审记录
- 2026-12-04 梗配置（首页卡片、落地页导语、常见问题、分享图）交 Gemini 4 Neon 复审，原文与建议见私有验收记录 `copy-review-config.md`。主控核对后全部采纳：补「宠物」与「一张图里两个角色」、导语写明无声、真人限制改成短句、拥抱的常见问题改问「有没有声音」、分享图改成不暗示真人的说法（拥抱标题改 MAKE THEM / HUG）。标题都只说是什么，未改。
- 2026-12-04 页面文字（页头页脚、首页、梗页、生成页与舞台、投诉页、我的视频、法律页与本次改的模板文案）交 Gemini 4 Neon 复审，原文与建议见私有验收记录 `copy-review-pages.md`。主控对照实际行为核对后采纳：免费额度报错不再重复「Get credits」、投诉声明只对版权与肖像投诉要求权利人身份、审核暂不可用时只请稍后再试、条款去掉「and other pictures」、失败说明不再归咎图片、首页不承诺「约一分钟」、退款页改为「跳过免费队」、美式拼写、余额单复数、重传提示说明原因、去掉 funnel 等术语。不采纳：排队眉题与排队说明保留设计师规格原文；优先排队说明保留 spec 原句（主人口径）；投诉处理时限按主人定的「24–48 小时先下架再审」统一，不改成只审核。
- 2026-12-05 页面与计费分支整合后的第二轮意见及补审原文见 私有验收记录 `copy-review-pages-2.md`。采纳赠分资格与单复数、双角色拥抱、图片申诉与代理人举报、退款及销户说明。排队按钮随实际规则切换：有效购买可提升正在免费队列中的任务，按预扣积分判定时只显示 Get credits。复制按钮和退分状态保留设计稿文字，积分包有效期以定价页显示为准。

- #12 首轮审查修订的 Neon 原始意见与定稿复核见 私有验收记录 `copy-review-pr12-r1.md`。采纳个人账号、一次性购买、上传图标签、取消退款、Hug 分享图和举报处理顺序的意见。保留「3 valid complaints」区分有效投诉与收到的举报。

- 2026-12-05 本人及授权照片的上传确认、审核报错、主页、两个梗的 FAQ、分享说明、投诉分类、服务条款和隐私说明均由 Gemini 4 Neon 复审，原文见 私有验收记录 `copy-review-pr7-photo-consent.md`。采纳逐图授权、风险和回复指引的建议。英文条款现有段落已提供可点击的申诉入口，避免重复添加相同说明。
