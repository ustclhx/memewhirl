import { defineTemplateConfig } from '@memewhirl/config'

/**
 * 模板配置：功能开关与产品形态，改代码、重新部署才生效（docs/02-project-structure.md §3）。
 * 省略的项取 `@memewhirl/config` 中的默认值；密钥与可在后台修改的运行时设置不放在这里。
 * apps/web 经 `apps/web/src/server/template-config.ts` 读取。
 */
export default defineTemplateConfig({
  app: { name: 'MemeWhirl', url: 'https://memewhirl.com', supportEmail: 'support@memewhirl.com' },
  shareCards: { defaultTtlDays: 90 },
  i18n: { enabled: false, locales: ['en', 'zh'], defaultLocale: 'en' },
  tenancy: {
    multiTenant: false, // false = 仅个人空间；true = 允许团队 workspace
    maxWorkspacesPerUser: 5,
  },
  auth: {
    emailPassword: true,
    requireEmailVerification: false, // 邮箱密码注册是否必须先验证邮箱才能登录；默认否，领取注册赠送积分时才要求验证
    emailOtp: true, // 邮箱验证码登录（emailOTP 插件）
    magicLink: false, // 魔法链接登录（magicLink 插件）
    oauth: ['google'],
    twoFactor: false,
    turnstile: true,
    sessionDays: 30, // 登录保持天数：期间内访问过就自动续期；登录页同期标出上次使用的登录方式
  },
  billing: {
    enabled: true, // 计费依赖积分；关闭计费时同时关闭 AI
    // 写入 Stripe 结账元数据，并用来忽略同账户下别的项目的付款通知。同一 Stripe 账户下各项目使用不同标识，上线后保持固定
    appId: 'memewhirl',
    // 订阅付款卡账单上的站名（只用于 Stripe 新建的订阅商品）：多个站共用一个 Stripe 账户时设成本站名，如 'GANJIDAY'；独立账户保持 null
    statementSuffix: null,
    // 结账页展示顺序。PayPal 商家账户受限期间不提供 PayPal（定价页、账单页不出现，服务端拒绝建单）；
    // 接入代码与凭据保留，解除限制后加回 'paypal' 再发布
    providers: ['stripe'],
    currency: 'usd',
    signupBonusCredits: 15, // 用户领取时触发邮箱验证，验证完成后发放
    pastDueGraceDays: 7, // past_due 期间保留权益的天数
    subscriptionCreditGraceHours: 24, // 订阅积分批次在周期末之后的额外有效期
    overage: {
      // 实际消耗超出预扣时平台承担的上限，超出部分从余额补扣 / 记欠费
      maxRatio: 0.2, // 单次最多承担预扣额的 20%
      maxCredits: 50, // 单次最多承担 50 积分
      dailyBudgetPerWorkspace: 200, // 每个空间每天最多承担 200 积分
    },
    refundWindowDays: 30, // 可申请退款的付款时间范围；退款需人工审核，默认不主动退
  },
  credits: { enabled: true, dailyEnabled: false },
  // 后台时间显示的时区（IANA 名称）：列表、详情与导出按它显示；每日汇总仍按 UTC 日切分
  admin: { timeZone: 'Asia/Shanghai' },
  marketing: {
    enabled: true,
    // 预渲染营销页的首屏关键路径（docs/02-project-structure.md §3）：
    // after-paint 首帧后再加载水合脚本；used 只内联本页用到的样式；预算为首页客户端脚本 gzip 合计上限（字节）
    performance: { hydration: 'after-paint', criticalCss: 'used', homeScriptGzipBudget: 220000 },
    // 数据背书：只填真实可查的数值与来源，模板不提供示例数字；items 为空时区块不渲染。例如
    // items: [{ value: '12,000+', label: { en: 'Registered users', zh: '注册用户' } }],
    // source: { en: 'Platform data as of 2026-10', zh: '平台统计，截至 2026-10' },
    stats: { items: [], source: null },
    // 「如何开始」流程：按顺序编号，为空时区块不渲染。第一版只写实际提供的能力
    steps: [
      {
        title: { en: 'Upload a picture', zh: '上传图片' },
        description: {
          en: 'Use artwork, a pet picture or a photo where everyone is 18 or older and agrees to appear in your AI video.',
          zh: '可用卡通、手绘、吉祥物、宠物图片或真人照片。照片中的每个人都须年满 18 岁，并同意出现在这段 AI 视频中。',
        },
      },
      {
        title: { en: 'Pick a meme', zh: '选一个梗' },
        description: { en: 'Nothing to type.', zh: '不用打字。' },
      },
      {
        title: { en: 'Get your video', zh: '拿到视频' },
        description: {
          en: 'A short silent clip, labeled AI Generated and saved to My videos.',
          zh: '一段无声短片，标注 AI 生成，保存在「我的视频」。',
        },
      },
    ],
    // 梗卡片（编号产品矩阵）：与梗配置一一对应；image 省略时显示占位框，示例素材到位后填 src
    products: [
      {
        title: { en: 'Dance', zh: '跳舞' },
        description: {
          en: 'Make a dance video from one full-body picture.',
          zh: '用一张全身图做跳舞视频。',
        },
        primary: {
          label: { en: 'Make a dance video', zh: '做跳舞视频' },
          href: '/create?meme=dance',
        },
        secondaryHref: '/pricing',
        // 次级链接文字写目标的主词或具体说明，不用「了解更多」（docs/seo-internal-linking.md）
        secondaryLabel: { en: 'Pricing', zh: '定价' },
      },
      {
        title: { en: 'Hug', zh: '拥抱' },
        description: {
          en: 'Make a hug video from one picture of two.',
          zh: '用一张同框图做拥抱视频。',
        },
        primary: { label: { en: 'Make a hug video', zh: '做拥抱视频' }, href: '/create?meme=hug' },
        secondaryHref: '/pricing',
        secondaryLabel: { en: 'Pricing', zh: '定价' },
      },
      {
        title: { en: 'Sway', zh: '摇摆舞' },
        description: {
          en: 'Make a side-to-side sway video from one full-body picture.',
          zh: '用一张全身图做左右摇摆视频。',
        },
        primary: {
          label: { en: 'Make a sway video', zh: '做摇摆舞视频' },
          href: '/create?meme=sway',
        },
        secondaryHref: '/pricing',
        secondaryLabel: { en: 'Pricing', zh: '定价' },
      },
      {
        title: { en: 'Headbop', zh: '点头舞' },
        description: {
          en: 'Make a headbop animation from one picture.',
          zh: '用一张图片做点头舞动画。',
        },
        primary: {
          label: { en: 'Make a headbop video', zh: '做点头舞视频' },
          href: '/create?meme=headbop',
        },
        secondaryHref: '/pricing',
        secondaryLabel: { en: 'Pricing', zh: '定价' },
      },
      {
        title: { en: 'Fashion Show', zh: '时装秀' },
        description: {
          en: 'Make a front-row fashion show video from one photo.',
          zh: '用一张照片做时装秀前排视频。',
        },
        primary: {
          label: { en: 'Make a fashion show video', zh: '做时装秀视频' },
          href: '/create?meme=fashion-show',
        },
        secondaryHref: '/pricing',
        secondaryLabel: { en: 'Pricing', zh: '定价' },
      },
    ],
    // 右下角悬浮 AI 入口：点击跳转 href（未登录先到登录页），不内嵌对话
    aiEntry: { enabled: true, href: '/app' },
  },
  // 站内链接规范（docs/seo-internal-linking.md）：模板自身以 enforce 运行构建后链接图检查；
  // 衍生项目未配置时为 report（只报告），修正孤岛与死链后再改为 enforce
  seo: { linking: { mode: 'enforce' } },
  // 界面主题：preset 'neutral' | 'blue' | 'violet' | 'green'；shape 'sharp' | 'rounded' | 'pill'；
  // density 'default'（36px 控件）| 'compact'（28px）。品牌色写在 apps/web/src/styles/brand.css
  // appLayout：App 区布局，'sidebar' 工作台侧边栏 | 'topbar' 原有顶部布局
  ui: { preset: 'neutral', shape: 'pill', density: 'default', appLayout: 'sidebar' },
  ai: {
    // 第一版只做视频梗：关闭 AI 文字对话（agents 插件依赖它，一并停用）
    text: {
      enabled: false,
      thinking: { default: 'off', userToggle: false },
      reasoning: { display: false },
      failedReplyRefund: 'no-visible-output',
    },
    image: false,
    video: true,
    // 新建模型时的默认计费方式，后台可逐个模型修改：'per_call' 按次 | 'token' 按 token | 'per_unit' 按张/秒
    defaultPricingMode: { text: 'token', image: 'per_call', video: 'per_call' },
  },
  plugins: {
    'admin-mcp': {},
    media: { providers: ['fal', 'replicate', 'kie', 'yir', 'mock'] },
    studio: { galleryEnabled: false },
  },
  features: {
    analytics: 'plausible',
    publicApi: false,
    blog: false,
    docs: false,
    waitlist: false,
    newsletter: false,
    guides: false,
  },
  analytics: {
    pvuvSites: 'memewhirl.com=gggWN5cg',
    plausibleDomain: '',
    plausibleHost: '',
    plausibleSites: '',
  },
})
