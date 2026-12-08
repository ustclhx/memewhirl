<!-- 由 pnpm growth:provision --apply 生成，请勿手工修改；见 docs/runbooks/growth-provision.md。 -->
# memewhirl 增长数据源

生成时间：2026-12-08T04:59:21.315Z；模板版本：0.16.0

## production

站点：`https://memewhirl.com`

| 数据源 | 标识 |
|---|---|
| 管理员 MCP | — |
| Plausible | — |
| pvuv | `memewhirl.com` → `gggWN5cg`<br>`钥匙串` → `pvuv-provision-token` |
| Google Search Console | — |
| Bing Webmaster | — |

## 步骤状态

| 步骤 | 状态 |
|---|---|
| pvuv | 已执行 |

## 机器可读

增长官按下面的 JSON 取数；内容只有标识，不含密钥。

<!-- growth-sources:json -->
```json
{
  "project": "memewhirl",
  "generatedAt": "2026-12-08T04:59:21.315Z",
  "template": "0.16.0",
  "environments": {
    "production": {
      "appUrl": "https://memewhirl.com",
      "pvuv": {
        "sites": {
          "memewhirl.com": "gggWN5cg"
        },
        "keychain": "pvuv-provision-token"
      }
    }
  },
  "steps": {
    "pvuv": "done"
  }
}
```
<!-- /growth-sources:json -->
