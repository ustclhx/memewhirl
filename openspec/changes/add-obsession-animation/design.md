## Context

现有梗页（`routes/$memeSlug.tsx`）绑定梗配置，加一条记录会连带改变页头导航与梗卡片，所以新页走独立静态路由。公开页清单（`features/seo/pages.project.ts`）同时供站点地图、llms.txt、内链校验与分享图使用，预渲染另有名单（`features/marketing/prerender.ts`），两处都要登记。首页初始脚本 gzip 预算 220,000 B，构建时由 `scripts/check-home-bundle.mjs` 检查。

## Decisions

### D1 引擎：部件 + 8 档关键姿态 + 进度插值
- 8 档节点在 0、14、29、43、57、71、86、100；档位名取最近节点，正好居中时取后一档。设计师给出 8 帧关键姿态（眉、眼睑、瞳孔、嘴、舌、腮红、汗滴、阴影等路径与透明度），相邻两帧按 smoothstep `u²(3−2u)` 插值（路径逐数字插值）；BPM = round(62 + 1.34 × 进度)。
- 四个原创角色（Pip、Rue、Sol、Bean）只换领口、底形、细节与鼻子，表情关键帧共用；双眼特写有自己的 8 帧。
- 心跳相位按 BPM 对时间积分，拖动时不跳变。
- 导出时间线：进度 = round(目标 × s(min(t/7, 1)))，最后 1 秒停住、心跳相位不再前进；只有目标为 0 时前 7 秒眨眼。装饰浮动的时钟在成片和主动播放时与播放时钟相同、从零开始并在第 7 秒停住，末秒整帧定格。
- `scene.ts` 只用 Canvas 2D 与 `Path2D` 画画面；角色与眼睛的造型是设计稿导出的路径数据（`art-data.ts`，文件头记作者与来源），换稿只换这份数据。画面固定配色，与站点深浅色无关；档位名、百分比、滑轨、心率与水印都画进画面，导出与预览同一函数。

### D2 页面与加载
- 服务端只输出静态首帧海报（`public/obsession/poster.svg`，设计稿默认画面：Pip、Pizza、100%）与完整正文；浏览器挂载后用画布替换海报。
- 路由组件随 TanStack 自动分包，只在本页加载；视频与 GIF 导出模块点击时 `import()`；GIF 编码在同源模块 Worker 里跑，gifenc 只进 Worker 分包。
- 首页、页头、页脚的链接 `preload={false}`，旧页不下载本页任何代码；`scripts/check-obsession-bundle.mjs` 在构建时从 HTML 脚本与水合入口的 import() 出发，递归追踪静态导入、模块顶层立即执行的 import()（含 Vite 预加载及其依赖）与启动脚本里创建的 Worker（函数里才执行的 import() 不算），按 sourcemap 识别模块来源并查 Worker 资源名，首页与各梗页只许出现入口链接与 head 用的纯数据模块；四个梗页首屏脚本 gzip 比改动前基准多出超过 1 KiB 判失败；本页启动脚本不含导出与编码代码。
- 路由 head 不拆包：FAQPage 结构化数据随正文输出（`JsonLd`），避免问答文案进入所有页面都下载的路由树。

### D3 导出
- 视频：720×1280 离屏画布 `captureStream(24)` 交 `MediaRecorder`，不接音轨。按 `video/mp4;codecs=avc1`、`video/mp4`、`video/webm;codecs=vp8`、`video/webm` 的顺序逐个尝试宣称支持的格式，构造、启动或录制出错，录出的文件解不开，或可播放时长与 8 秒相差超过 0.75 秒（编码掉帧）时换下一种，都不合格则按导出失败处理；以录出并通过校验的那种定后缀，结果区显示解码出的实际尺寸。正常结束、取消、切后台与出错（含帧回调里的异常）都走同一清理（帧回调、定时器、监听、轨道），stop 最多等 2 秒。取消覆盖录制、stop 与读回校验各阶段：校验中取消即释放对象地址，发布结果前再查一次，取消不会改试下一种格式。切到后台时中止并说明，保留设置，建议 GIF。导出模块加载失败按导出失败处理；同一时间只有一个导出任务，取消或离页后旧任务的结果不再写回。
- GIF：主线程按帧号画 80 帧（10fps × 8 秒），每帧 `getImageData` 后 transfer 给 Worker；Worker 用首帧和关键姿态帧采样量化出全局 256 色调色板，`applyPalette` + `writeFrame`（100ms、无限循环）；全局调色板只写在第一帧，后续帧不带局部调色板。调色板样本只读缩略画布。收到确认再画下一帧，避免囤积原始帧。可取消（终止 Worker、回收地址）。分配失败时改出 360×640 并如实标注尺寸。
- 移动端结果保留预览，提供再次保存与系统分享（`navigator.share` 带文件，可用时）。

### D4 隐私
- 文字与首字母只在内存里，不进地址、日志、统计、存储或结构化数据；纯文本绘制，按字形簇（`Intl.Segmenter`；没有它的旧浏览器用按 Unicode 字形簇规则自行切分的回退）限长，首字母限一个字母，去掉控制符。
- 本页不提供任何图片输入。`features/obsession/` 不许有 `fetch`、`XMLHttpRequest`、`sendBeacon`、`WebSocket`、`EventSource`（守卫测试）。
- 录屏统计（Clarity）若开启，画布和输入框加 `data-clarity-mask`。

### D5 SEO 与入口
- `features/obsession/seo.ts` 纯数据：path、title「Obsession Animation Maker (Free)」、titleMain、anchorShort、parent `/`、lastmod、cover `/obsession/og.png`。描述走消息键，经 `seo/descriptions.ts` 运行时换上。
- head（`features/obsession/head.ts`，路由与守卫测试共用）：pageHead + BreadcrumbList，面包屑末项与可见面包屑同词；分享图替代文字用设计稿的画面描述（`SeoPage.coverAlt`）；FAQPage 在正文里与问答同源输出。品牌守卫解析消息 JSON 并检查实际渲染的标题、描述、替代文本与结构化数据，先做 Unicode 与大小写归一化。
- 入口：页头 `navItems` 增加一项（桌面与手机菜单同一数组），页脚加一个链接，HomeGuide 后一句正文链接。

### D6 转化
- 点击下载或系统分享成功后（浏览器无法确认文件已落盘，点下载即视为保存意图）在结果区下方显示次级链接「Make a video with your own photo」到 /create，旁边说明按积分使用并链到 /pricing；`memeGenerationOpen()` 为假时整组不显示，免费导出不受影响。不自动跳转、不带用户输入。

## Risks / Trade-offs

- 移动浏览器的 MediaRecorder 支持参差：按实际格式标明，失败时引导 GIF。
- 大画布 GIF 内存高：逐帧确认、失败降级 360×640。
- 气泡文字限 12 个字形簇；最小字号仍放不下时提示缩短，气泡留空、保存不可用。
