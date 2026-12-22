## Why

搜索「is kling 4.5 free」「free kling 4.5」「kling 4.5 cost」的访客想知道三件事：能不能免费试、去哪试、做一条和反复试几次各要多少。现有页面都不回答。新增一个英文独立指南页，把免费条件、本地成本计算器和多平台价格放在一处，再轻提示本站自己的梗工具。方案与取舍见私有验收记录 `plan.md`（事项 377）。

## What Changes

- 新公开页 `/kling-4-5-cost`：首屏给免费条件、核对日期、功能页外链与 5 秒示例；`#free`、`#calculator`、`#compare` 三个锚点区块；问答与独立声明。
- 本地费率表 `features/kling-cost/rates.ts`：每行带平台、模式、分辨率、单位、费率、来源、核对日、条件和可选限时价；示例、表格、计算器读同一份。
- 计算器纯前端：接口与第三方按秒计价；Kling 网页账户按条手填扣分与余额。
- SEO：预渲染、站点地图、自指 canonical、原创分享图、BreadcrumbList 与 FAQPage。
- 入口：首页说明里一条文字链接、页脚一条，不预取。
- 守卫：误导性用词、费率核对日超过 30 天、旧页启动脚本不含本页代码。

不做：抓价任务、服务端接口、Kling 生成、代领额度、推广链接、对方标志与截图、Product/Offer/评分结构化数据、多语言。

## Capabilities

### New Capabilities
- `kling-cost-page`: Kling 4.5 免费说明、成本计算器、费率数据、来源与时效、SEO、入口与守卫。

### Modified Capabilities
（无。首页与页脚只加链接，不改既有行为与首屏。）

## Impact

- 代码：`routes/kling-4-5-cost.tsx`、`features/kling-cost/`、`messages/en/kling-cost.json`、`features/seo/pages.project.ts`、`features/seo/descriptions.ts`、`features/marketing/prerender.ts`、`site-footer.tsx`、`features/memes/ui/home-guide.tsx`、`scripts/check-kling-cost-bundle.mjs`。
- 无数据库、接口、密钥、依赖变化。费率须在 30 天内复核一次，否则测试失败。
