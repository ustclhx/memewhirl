## Why

TikTok 上「obsession 滑块」短视频正热，访客想马上做一条：拖滑块从嫌弃变成着迷，配一个首字母或小物件，存成竖屏短片发出去。MemeWhirl 现有的梗都要上传照片、用积分走 AI 生成，接不住这批访客。新增一个免登录、全在浏览器里画和导出的免费滑块页，抢搜索和分享窗口，再把愿意用真照片的人引到现有 AI 视频。方案与取舍见私有验收记录 `plan.md`（事项 374）。

## What Changes

- 新公开页 `/obsession-animation`：首屏唯一 H1、一句说明和滑块器；两种玩法（原创卡通主角配思想气泡、双眼特写配首字母），8 档表情从 Disgust 0% 到 Really Obsessed 100%，心率 62→196 BPM（只是动画效果）。
- 气泡内容只有短文字、单个首字母和本地自绘图标白名单；不提供文件选择、摄像头、拖图、粘图或网址加载。
- 免登录导出：720×1280、8 秒（0 平滑升到选定值，末尾停 1 秒）静音视频（MediaRecorder，按实际录出的格式标明）与 GIF（gifenc，同源 Worker 逐帧编码，10fps，可取消，内存不够时如实降到 360×640）；右下角小号 memewhirl.com 水印。
- SEO：独立预渲染页，注册进公开页清单（站点地图、llms.txt 各一次），canonical、BreadcrumbList 与 FAQPage、自绘 1200×630 分享图。
- 入口：首页 HomeGuide 后一句正文链接、页脚一个链接、页头导航一项（手机菜单同步），都不主动预取。
- 转化：保存成功后一个次级链接到 /create（说明那边按现有规则用积分，并链接 /pricing），受 `memeGenerationOpen` 控制。
- 守卫测试：品牌与版权词、滑块器代码无网络调用、旧页初始脚本不含滑块器与编码库。
- 新增唯一依赖 gifenc 1.0.3（MIT，离线编码，不发任何请求）并登记。

不做：照片、声音、付费去水印与 1080p（第二期，涉及积分写入另行请示）、把状态写进地址、多语言。

## Capabilities

### New Capabilities
- `obsession-animation`: 免费本地滑块动画页的画面、交互、导出、隐私、SEO、入口与守卫。

### Modified Capabilities
（无。首页、页头、页脚只加链接，不改既有行为与首屏。）

## Impact

- 代码：`apps/web/src/routes/obsession-animation.tsx`、`apps/web/src/features/obsession/`（新）、`apps/web/messages/en/obsession.json`（新）、`features/seo/pages.project.ts`、`features/marketing/prerender.ts`、`site-header.tsx`、`site-footer.tsx`、`features/memes/ui/home-guide.tsx`、`packages/ui/src/project`（滑块）。
- 依赖：`gifenc`；`docs/third-party.md`、`scripts/third-party-deps.json`。
- 数据、接口、环境变量、定价、积分、支付：无变化。
