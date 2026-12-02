# API ↔ 界面映射（2026-11-25）

> 依据：`api-reference.md`（`main` @ `495c439`）。
> 目的：先把「界面每个数字/状态从哪个接口哪个字段来」钉死，再动代码。
> 需求编号见 `docs/05`，任务编号见 `docs/03`。

## 0. 决策与落地状态（2026-11-25）

> 原则：**一律以 API 能力为准，改我们的界面去适配**，不为界面造后端没有的概念。

| # | 冲突 | 决策 | 落地 |
| --- | --- | --- | --- |
| C1 | 币种与单位 | 全面改用**积分**（1 积分 = ¥1），删掉 USD 展示 | ✅ `6443d1b` |
| C2 | 双 scope | **放弃「此电脑」**（API 无设备维度），改为**按应用归因**筛选（`sourceApp`） | ✅ `35af9a3` |
| C3 | 分组/倍率 | 删除。改为「主 Key · 后四位 / 按积分计费 / 默认模型」 | ✅ `d2e1dbc` |
| C4 | 桌面端登录 | 客户端全链路实现完毕：PKCE、loopback `127.0.0.1:53100/callback`、换令牌、加密存储、自动刷新、登出。**仅差平台白名单** | ⏸ 待平台配合（`33295b2`） |

C4 的替代路径（不阻塞其它工作）：桌面端接入本身**只需要一把 Key**（写进 `ANTHROPIC_AUTH_TOKEN`），可以不登录完成接入；但「余额 / 用量 / 请求明细」必须持有 Bearer 令牌才能查，所以概览那半边在登录打通前仍是占位。

## 1. 原冲突清单（保留备查）

| # | 冲突 | 现状 | 影响 |
| --- | --- | --- | --- |
| **C1** | **币种与单位** | UI 显示 USD（`$3,826.12`），API 只有积分（1 积分 = ¥1）+ `*Micro` 整数 | 所有金额展示、图表、请求明细 |
| **C2** | **「此电脑 / 整个账号」** | API 按 keyId / sourceApp / app 归因，**没有设备维度**；个人账户只有一把主 Key、一个积分池 | F-02 双 scope 直接落不了地 |
| **C3** | **「分组（倍率 1）」** | C 端 API 没有分组概念，只有模型级 `discount_ratio` 和全局 `creditsPerUsd` | 详情页接入配置四字段要改 |
| **C4** | **桌面端登录** | Keycloak 授权码 + PKCE，`redirect_uri` 白名单是 `https://account.callfansai.com/*` | Electron 拿不到回调，登录接不通 |

其余可对齐的部分都列在下面。

## 1. 单位换算（全局规则）

```ts
const microToCredit = (micro: number) => micro / 1_000_000   // 1 积分 = 1e6 micro
const creditToYuan = (credit: number) => credit              // 1 积分 = ¥1
// 反向：一次调用的积分 = ceil(USD × creditsPerUsd(7.2) × 折扣 × 1e6) micro
```

界面改动：**把所有 `$` 换成「积分」或 `¥`**，`formatUSD` → `formatCredits`。

## 2. 概览页映射

| 界面元素 | 接口 | 字段 / 换算 | 备注 |
| --- | --- | --- | --- |
| 余额 `$3,826.12` | `GET /api/v1/consumer/entitlements` | `availableMicro / 1e6` | 可花费额度；`budgetMicro` 是网关放行口径（已扣安全边际 2 积分） |
| 更新于 15:06 | 同上 | `asOf` | 或本地请求时间 |
| 今日费用 | `GET /api/v1/consumer/usage` | `costMicro / 1e6`，`from=今日0点(Asia/Shanghai)&to=now&bucket=hour` | **必须按 Asia/Shanghai 自然日**，不能用本机时区 |
| 今日请求数 | 同上 | `requests` | — |
| 今日 Token | 同上 | `promptTokens + completionTokens` | **`cachedTokens` 已含在 `promptTokens` 内**，不能再加 |
| 本月费用 | 同上 | `costMicro / 1e6`，`from=本月1日` | — |
| 本月请求数 | 同上 | `requests` | — |
| 余额约可用 N 天 | 计算 | `availableMicro / (本月costMicro / 已过天数)` | 与参考产品口径一致 |
| 累计费用 | `GET /api/v1/consumer/entitlements/balance` | `consumedMicro / 1e6` | 比按窗口查 usage 更准 |
| 累计 Token / 累计请求数 | **无** | — | ⚠️ `usage` 窗口上限 400 天，没有累计接口 |
| 30 天趋势 | `GET /api/v1/consumer/usage` | `bucket=day&from=to-30d`，取 `series[0].points[]` 的 `start` + `costMicro` | 合计用响应的 `costMicro` |
| 模型费用分布 | 同上 | `groupBy=model`，`series[].label` + `costMicro` | `label` 是模型 id（如 `gpt-image-2.5-flare`），友好名要用 `/public/models` 的 `family` 映射 |
| 最近请求 12 条 | `GET /api/v1/consumer/usage/logs` | `limit=12`，`items[]` | 字段完全够用，见下表 |

### 请求明细字段对照

| 表格列 | API 字段 | 说明 |
| --- | --- | --- |
| 时间 | `occurredAt` | ISO Instant，需按 Asia/Shanghai 渲染 |
| 模型 | `model` | 原始 id |
| 输入 | `promptTokens` | — |
| 输出 | `completionTokens` | — |
| 缓存 | `cachedTokens` | 含在 prompt 内，仅展示 |
| 费用 | `costMicro / 1e6` | 平台账口径（含折扣，未扣核销） |

可选列（现在 UI 没有，但接口给了）：`status`、`keyAlias`、`sourceApp`、`callType`、`upstream`。

## 3. 详情页映射

| 界面元素 | 接口 | 字段 | 备注 |
| --- | --- | --- | --- |
| 应用是否安装 / 版本 | 本地探测（已有） | — | 不依赖 API |
| 「已接入」状态 | 本地读配置（已有） | — | 键名是否存在 |
| **密钥尾号** | `GET /api/v1/consumer/api-key` | `hint`（后 4 位） | 与本地读到的末 4 位应一致，可互相校验 |
| **密钥明文**（写入配置用） | `POST /api/v1/consumer/api-key/reveal` | `key`（**待核实**） | 首次调用自动生成；写到 `ANTHROPIC_AUTH_TOKEN` |
| 密钥是否已存在 | 同上 | `exists`、`keyId` | — |
| **分组（倍率 1）** | **无对应** | — | ⚠️ C3：只能改用 `discount_ratio` 或干脆去掉 |
| **密钥名称** | **无对应** | — | ⚠️ C4 相关：主 Key 没有 name 字段，成员 Key 才有 |
| 默认模型 | `GET /api/v1/public/models` | `models[].id` / `family` | 匿名可查，可用于下拉 |
| 接入探活（F-11） | `GET /api/v1/consumer/me` 或 `/app/me` | 401 / 403 `account_disabled` / 409 `billing_account_provisioning` | 见 §5 错误码 |
| 重新安装 / 卸载应用 | **无对应** | — | 需平台包分发（D8），接口文档未覆盖 |
| 安装进度 / Cowork | **无对应** | — | 同上 |

### 累计口径：平台缺接口（2026-12-02）

概览要显示「累计消耗 / 累计 Token / 累计请求数」，三者来源不同：

| 指标 | 现状 | 来源 |
| --- | --- | --- |
| 累计消耗 | ✅ 可用 | `GET /consumer/entitlements/balance` 的 `consumedMicro` |
| 累计 Token | ❌ 无接口 | — |
| 累计请求数 | ❌ 无接口 | — |

`GET /consumer/usage` **查询窗口最长 400 天**，没有累计口径；按窗口逐段拉取既不准确
（窗口边界、时区、去重都要自己扛）也太重（多次请求 + 限流 10 次/分钟），因此不做拼接。

**建议后端补一个累计接口**（命名可调整，字段含义不变）：

```
GET /api/v1/consumer/usage/total
200 {
  "requests": 128493,          // 账户全生命周期请求数
  "promptTokens": 412000000,   // 输入（含缓存命中部分）
  "completionTokens": 86000000,
  "cachedTokens": 31000000,    // 可选，已含在 promptTokens 内
  "costMicro": 1293800000,     // 可选，与 balance.consumedMicro 应一致，便于对账
  "timezone": "Asia/Shanghai", // 可选
  "asOf": "2026-12-02T07:00:00Z"
}
```

- 语义：账户从开户到现在的累计，不做自然日切分；一次查询返回，不接收 from/to。
- 客户端已就位：`DashboardData.totalTokens` / `totalRequests` 是可选字段，
  `dashboard.ts` 拿到接口后填两个字段即可，概览会自动从「—」变成真实数字，不需要改 UI。
- 若产品决定不做这两个指标：请明确回复，客户端会**直接移除这两格**，而不是长期挂空指标。

在接口就绪前，界面**不显示这两格**（没有就不占位，避免出现一排空指标），
**更不得用 30 天或 400 天窗口的数据冒充累计值**。

### reveal 的返回字段：已核实为 `key`（2026-12-02）

真实账号调用验证完成。日志证据（`%APPDATA%\CPilot\logs\app-2026-12-02.log`）：

```
2026-12-02T09:49:37.925Z [ipc] auth:provision-key ok field=key
2026-12-02T09:49:48.210Z [ipc] auth:provision-key ok field=key
```

两次都命中 `key`，与接口文档一致。`api-key.ts` 里仍保留
`key` → `apiKey` → `api_key` → `secret` 的兜底顺序与 `data` 包裹兼容，
但**主字段是 `key`**：服务端换名时会先在日志里出现 `field=apiKey` 这类记录，
再据此决定要不要调整，不会静默断链。

排查手段（保留）：

- 取到密钥：`auth:provision-key ok field=<命中字段> changed=<是否换了另一把>`，只记字段名与布尔值；
- 取不到：`auth:provision-key empty keys=<响应顶层键名>`；
- 触发方式：设置 → 模型与密钥 → **从平台重新获取密钥**，然后看日志。

### 密钥是「推理凭证」，不是登录凭证（2026-12-02）

`reveal` 返回的 `key` 只做一件事：**调用平台推理网关**。
登录是另一套（OIDC / SSO）：access_token 与 idToken 只用于调账号接口
（`/consumer/me`、`/consumer/usage` 等），不会写进任何应用配置。

客户端拿到 key 后写到三处，每一处都和网关地址成对出现：

| 目标 | 配置项 |
| --- | --- |
| Claude Code | `~/.claude/settings.json` → `env.ANTHROPIC_BASE_URL` + `env.ANTHROPIC_AUTH_TOKEN` |
| ChatGPT / Codex | `~/.codex/config.toml` → `base_url` + `[shell_environment_policy.set].OPENAI_API_KEY` |
| Claude 桌面版 | `configLibrary/<id>.json` → `inferenceGatewayBaseUrl` + `inferenceGatewayApiKey` |

所以结论是：**key 只对签发它的那个网关有效**。平台默认网关是
`https://api.callfansai.com`（`CPILOT_GATEWAY_URL` 可覆盖，私有部署时即部署方地址）。

换网关必须换 key：

- **继续用平台网关** → 用平台签发的 key。注意 `reveal` 对同一账户返回的始终是那一把，
  所以「重新获取密钥」看到的尾号不会变，这不是没生效。
- **换成第三方聚合站**（例如 `claude-gpt.cc`，它是独立的中转平台，有自己的账号与密钥体系）→
  必须填该站自己签发的 key；平台 key 在那里必然 401，重新登录也改变不了。
- **走第三方网关时，概览的用量对不上**：消耗 / 请求数来自平台 `entitlements` 与 `usage`，
  请求没经过平台就不会被计入，界面上的数字会停住。

界面对此有两个提示：地址与平台网关不同源时，在输入框下注明「这不是平台网关」；
401 时显示实际请求地址，并把排查方向指向「地址与密钥是否同一套」。

### 关于「密钥已失效」与网关地址

`GET {baseUrl}/v1/models` 返回 401 时，**先确认地址与密钥是不是同一套**。
实测两个域名的无密钥响应完全不同：

```
api.callfansai.com → {"error":{"message":"Authentication Error, No api key passed in.", ...}}
claude-gpt.cc      → {"code":"API_KEY_REQUIRED","message":"API key is required in Authorization header ..."}
```

后者是另一套中转网关，有自己的密钥体系，平台签发的 key 在那里必然 401。
界面现在会把实际请求地址（如 `claude-gpt.cc/v1/models`）一并显示出来，
并对 401 给出「确认地址与密钥来自同一平台」的提示，而不是笼统地让用户重新登录。

### 可选的接入方式（关键）

文档里个人账户是「一把主 Key、可 reveal」，**没有任何按设备签发**的接口：

```
GET  /api/v1/consumer/api-key          → 元数据（hint 后4位）
POST /api/v1/consumer/api-key/reveal   → 明文（首次生成）
POST /api/v1/consumer/api-key/rotate   → 轮换，旧 Key 立即失效
POST /api/v1/consumer/llm-keys         → 兼容旧客户端，deviceId 参数被忽略
```

所以「每个应用一把独立密钥」（参考产品里 Claude / ChatGPT / Claude Code 三个不同尾号）**在我们平台做不到**，除非改后端或改用成员 Key（最多 20 把，但只能账户中心令牌管理）。

## 4. 设置页映射

| 界面元素 | 接口 | 字段 |
| --- | --- | --- |
| 邮箱 | `GET /api/v1/consumer/me` | `email` 或 `phone`（可能为 null） |
| 平台域名 | 配置写死 | `callfansai.com` |
| 设备编号 | 本地 `device.json`（已有） | **注意**：API 的 `X-Device-Fingerprint` 只存 HMAC 哈希，不返回 |
| 退出登录 | Keycloak `revoke` + 本地清理 | 见 §0.2 令牌寿命 |
| 版本 / 更新 | 无接口 | 需自建版本清单 |
| 开机自启 / 托盘 / 日志 | 本地（已实现） | — |
| 诊断上传 | 无接口 | 需另行约定 |
| 退出登录后的配置清理 | 本地 revert（已实现） | — |

## 5. 错误码 → 界面文案（F-11 探活要用的分支）

| code | HTTP | 界面应显示 |
| --- | --- | --- |
| `consumer_scope` | 403 | 令牌类型不对（不该出现，属实现 bug） |
| `account_disabled` | 403 | 账号已停用，请联系客服 |
| `billing_account_provisioning` | 409 | 权益账户正在开通，稍后重试（**可自动重试**） |
| `billing_account_inactive` | 409 | 计费账户不可用 |
| `catalog_unavailable` | 503 | 模型价目暂时不可用 |
| `billing_unavailable` | 502/503 | 计费服务不可用，稍后重试 |
| `too_many_requests` | 429 | 操作过于频繁，消息里带等待秒数 |
| `consent_required` | 400 | 未勾选条款（注册流程用） |

客户端约定：**按 `code` 分支，不按 `message`**（文档明确 message 会改词）。

## 6. 限流对 UI 的约束

| 场景 | 限额 | UI 要注意 |
| --- | --- | --- |
| 取 / 查看 / 轮换 Key | 10 次/分钟/用户 | 「接入」按钮必须防连点；reveal 不要自动重试 |
| 验证码校验 | 20 次/分钟 | 登录页倒计时 |
| 用量 / 日志 | 未见明确限制 | 仍应做 30~60 秒缓存，避免切 scope 时打爆 |

## 7. 实施顺序建议（4 个 Wave 3 子阶段）

```
3.1 只读展示（不阻塞登录）
    /public/models 匿名       → 模型下拉、友好名映射
    单位改造 USD → 积分        ← 先做，所有后续依赖它

3.2 登录打通（阻塞点 C4）
    Keycloak PKCE + 桌面回调方案

3.3 账务与用量（依赖登录）
    entitlements → 余额 / 累计
    usage        → 今日/本月/趋势/模型分布
    usage/logs   → 最近请求

3.4 接入（依赖 3.2 + C2/C3/C4 决策）
    api-key/reveal → 写入配置（复用已完成的 apply 编排）
```

## 8. 明确不要做的

| 不做 | 原因 |
| --- | --- |
| 按设备区分用量 | API 无设备维度（C2），本地也无法统计调用 |
| 按应用区分密钥 | 个人账户只有一把主 Key（C4） |
| 前端自己算扣费 | `costMicro` 是平台账口径，前端重算必然对不上 |
| 用 `message` 做分支 | 文档明确 message 会改词，只认 `code` |
| 把 `cachedTokens` 加进今日 Token | 它已包含在 `promptTokens` 里，重复加会翻倍 |
