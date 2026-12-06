# 上传图片审核评测

本工具用有权测试的 JPEG、PNG 或 WebP 图片核对上传审核效果。样本、来源、标注、回放数据及详细结果保存在仓库外的私有验收记录。使用含人物的素材前应取得相应授权。疑似未成年人类别只使用非性化测试图。

在仓库根目录使用 Node 22.18 或更高版本，传入按私有验收说明准备的样本目录，默认离线运行。回放使用样本目录中的 `mock-config.json` 作为测试配置，格式见 [Worker Secrets](../../PROJECT_SETUP.md#worker-secrets)。

```sh
node scripts/moderation/evaluate.mjs /path/to/external-samples
```

预发只使用模拟。真实评测会向模型服务商发送样本并产生用量，由发布负责人另行安排。审核指令见密钥 MODERATION_PROMPT，判定规则见密钥 MODERATION_CONFIG。规则缺失、无效或结果拿不准就拦。用户对审核结果有异议时，可前往 `/report` 申诉。

## 月度费用估算

以 30 天、每天审核 1,000 张、每张含图片在内使用 1,000 个输入 token 和 80 个输出 token 为例，月输入 3,000 万、输出 240 万。Gemma 4 26B A4B 每百万输入 $0.10、每百万输出 $0.30，模型用量约 **$3.72/月**。按每天前 10,000 Neurons 的账号共享免费额度计算，若该额度全部可用于审核且用量均匀，约 **$0.42/月**。此估算只计模型用量；实际按每日调用量、图片 token、输出长度和账号剩余额度结算。[模型详情](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) · [Workers AI 价目](https://developers.cloudflare.com/workers-ai/platform/pricing/)（2026-12-04 核对）。
