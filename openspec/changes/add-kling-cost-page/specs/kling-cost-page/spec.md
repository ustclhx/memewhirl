## ADDED Requirements

### Requirement: 独立的免费说明与成本页
系统 SHALL 提供公开预渲染页 `/kling-4-5-cost`，首屏有唯一 H1、独立指南署名、核对日期，并同时说明 480p Draft 不需付费订阅和每次仍扣积分。页面 SHALL 说明 MemeWhirl 与 Kling 积分不通用，MUST NOT 出现虚假的生成框、领取按钮、对方标志或截图。

#### Scenario: 没有脚本
- **WHEN** 访客禁用脚本打开页面
- **THEN** 仍可读到免费条件、5 秒示例、价格表、问答与外链，计算器位置说明需要脚本

### Requirement: 费率有来源且不猜数
每行费率 SHALL 带平台、模式、分辨率、单位、来源链接、核对日与条件；未确认的费率 MUST 留空并显示 Rate unverified，MUST NOT 显示为零。示例、表格与计算器 SHALL 读取同一份数据。

#### Scenario: 核对日超过 7 天
- **WHEN** 访客在核对日 7 天之后打开页面
- **THEN** 显示复核提示与来源，标准价仍照常估算

#### Scenario: 限时价到期
- **WHEN** 当前时间到达限时价截止时刻
- **THEN** 停止套用限时价；有标准价时改用标准价，没有时不显示金额并给出来源

#### Scenario: 转换只有限时价
- **WHEN** 转换费率只有限时价、访客已选草稿转 1080p，到达截止时刻或之后切回标签页
- **THEN** 立即撤下金额、保留所选流程并提示去来源查价；截止前可选该流程，截止后换到别的流程便不再提供

#### Scenario: 核对日超过 30 天
- **WHEN** 任一费率的核对日距今超过 30 天时运行测试
- **THEN** 测试失败并要求重新核价

### Requirement: 本地成本计算
计算器 SHALL 以整数累加计算单条、分项与总计，支持直接生成、只做草稿、草稿转 1080p；没有转换费率的平台 MUST NOT 提供转换。Kling 网页账户 SHALL 由访客手填每条扣分与余额，得出能做几条和还缺多少。输入 MUST NOT 写入地址、存储、网络请求或统计。

#### Scenario: fal 两份草稿加一次转换
- **WHEN** 选择 fal、5 秒、每条 2 份草稿、转 1080p
- **THEN** 1 条为 US$1.89，2 条为 US$3.78

#### Scenario: 余额不够
- **WHEN** 余额 29、每条 10 分、要做 3 条
- **THEN** 显示能做 2 条、还缺 1 分

#### Scenario: 无效输入
- **WHEN** 输入为非数字、负数、非整数、越界或大到无法精确计算
- **THEN** 对应字段下说明原因，结果区只提示改正，不显示金额，也不判断余额够不够；手填扣分或余额留空时提示要填什么

### Requirement: 收录与入口不影响旧页
该页 SHALL 进入站点地图与 llms.txt 各一次，canonical 指向自身，输出 BreadcrumbList 与同源 FAQPage，MUST NOT 输出 Product、Offer 或评分。首页说明与页脚 SHALL 各有一个不预取的链接；旧页的地址、Title、H1 与首屏 MUST 不变，首屏脚本 gzip 各自增加不超过 1 KiB。

#### Scenario: 旧页启动脚本
- **WHEN** 构建后检查首页、四个梗页与滑块页的启动脚本
- **THEN** 其中没有本页的费率、计算器与问答代码

### Requirement: 不暗示授权或保证
本页消息、元数据、替代文本与结构化数据 MUST NOT 出现 official、authorized、partner、endorsed、unlimited free、guaranteed lowest 等说法；独立声明的完整句按白名单放行。来源外链 SHALL 带 `nofollow noopener`，MUST NOT 带推广参数。

#### Scenario: 文案混入官方说法
- **WHEN** 有人在本页消息里写入 official
- **THEN** 守卫测试失败并指出字段
