## ADDED Requirements

### Requirement: 免费本地滑块动画页
系统 SHALL 提供公开页 `/obsession-animation`，首屏有唯一 H1、一句说明和滑块器；无需登录，画面全部在浏览器里绘制，不调用服务器、不调用模型、不扣积分。滑块 SHALL 覆盖 0–100%，分 8 档（Disgust、Neutral、Okay、Like、Love、Lovesick、Obsessed、Really Obsessed），心率随进度从 62 到 196 BPM，并标明只是动画效果。页面 SHALL 提供两种玩法：四个原创卡通角色任选其一配思想气泡、双眼特写配首字母。

#### Scenario: 拖动滑块
- **WHEN** 访客把滑块从 0 拖到 100
- **THEN** 画面表情经过 8 档变化，档位名、百分比与 BPM 同步更新，且无网络请求

#### Scenario: 键盘操作
- **WHEN** 访客聚焦滑块并按方向键、Home、End
- **THEN** 进度相应变化，读屏可读到百分比与档位名

### Requirement: 气泡内容只接受文字、首字母与本地图标
气泡 SHALL 只接受最多 12 个字形簇的短文字、单个字母和本地自绘图标白名单（草莓、玩具机器人、猫、星星）中的一项；内容为空时提示并禁止保存。页面 MUST NOT 提供文件选择、摄像头、拖放图片、粘贴图片或网址加载。用户输入 MUST NOT 写入地址、日志、统计、持久存储或结构化数据。

#### Scenario: 粘贴图片
- **WHEN** 访客向页面粘贴或拖入图片
- **THEN** 页面不接收，画面不变

### Requirement: 免登录导出视频与 GIF
系统 SHALL 导出 720×1280、8 秒的成片：从 0 平滑升到选定值，末尾停 1 秒；选 0 时保留眨眼。视频 SHALL 为无音轨，按 MP4/H.264、MP4、WebM/VP8、WebM 的顺序取浏览器实际支持的格式，下载前标明实际格式。GIF SHALL 为 10fps、无限循环，在同源 Worker 中逐帧编码，可取消；内存不足时改出 360×640 并如实标明尺寸。成片右下角 SHALL 有小号 memewhirl.com 水印。

#### Scenario: Chrome 导出视频
- **WHEN** 访客在桌面 Chrome 点击导出视频
- **THEN** 得到 720×1280、约 8 秒、没有音轨的文件，扩展名与实际格式一致

#### Scenario: 导出 GIF 中途取消
- **WHEN** 访客导出 GIF 时点取消
- **THEN** Worker 终止，页面回到可再次导出的状态

### Requirement: 搜索收录与入口
该页 SHALL 构建期预渲染，进入公开页清单（站点地图与 llms.txt 各列一次），canonical 指向自身无参数地址，输出 BreadcrumbList 与 FAQPage（与页面问答同源）和自绘 1200×630 分享图。首页正文、页脚与页头导航（含手机菜单）SHALL 各有一个链接，链接不主动预取；首页与旧梗页的 Title、H1、地址与首屏 MUST 不变。

#### Scenario: 旧页不加载滑块器
- **WHEN** 构建后检查首页与各梗页的初始脚本
- **THEN** 其中没有滑块器、GIF Worker 与 gifenc 代码，首页 gzip 不超过 220,000 B

### Requirement: 品牌与版权词守卫
本页的消息、预设名、元数据、解析后的 JSON-LD 和替代文本 MUST NOT 出现第三方品牌或版权 IP 词（如 google、gemini、genshin、honkai、star rail、ddlc、doki、monika、labubu、monster energy），统一大小写与 Unicode 后检查。

#### Scenario: 文案混入品牌词
- **WHEN** 有人在本页消息里写入 Gemini
- **THEN** 守卫测试失败并指出字段

### Requirement: 转化引导不影响免费导出
访客点击下载或系统分享成功后 SHALL 显示一个到 /create 的次级链接与积分说明（链接 /pricing），受 `memeGenerationOpen` 控制；关闭时只隐藏这组引导，免费导出照常可用。引导 MUST NOT 自动跳转或携带用户输入。

#### Scenario: 生成关闭
- **WHEN** AI 生成处于关闭状态
- **THEN** 保存成功区不显示引导，导出功能正常
