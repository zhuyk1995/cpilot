# 09 · 用户信息真实化与本机状态边界

> 本文是 2026-11-26 需求澄清后的执行计划。对应任务见 `docs/03-delivery-tracking.md`。
> 一句话：**能落地的先落地，做不到的明确写死，不许用 mock 冒充真实能力。**

## 1. 现状（已核实）

| 项 | 当前来源 | 证据 |
| --- | --- | --- |
| 姓名 `李坤`、套餐 `CLAUDE-GPT` | renderer 硬编码 | `src/renderer/src/data/mock.ts:20-24` |
| 设置页/侧栏邮箱 | 同上 | `SettingsPage.tsx:9,142`、`Sidebar.tsx:4,74` |
| 设备编号 | 真实，本地 `device.json` | `src/main/local/device.ts:39-66` |
| 邮箱/姓名 claims | **已拿到但未使用**：登录申请 `openid profile email`，idToken 原样存储，全项目无 JWT 解码 | `src/main/api/auth.ts:45`、`src/main/auth/store.ts:44` |
| `GET /api/v1/consumer/me` | 接口存在（未带 token 返回 401 而非 404），文档列为邮箱来源；生产代码未实现，字段未验证 | `docs/08-api-mapping.md:105` |
| 平台 API 其他端点 | 余额/权益/用量/用量日志/模型目录已实现 | `src/main/api/{billing,usage,models}.ts` |
| 本机安装探测 | 真实：装没装、版本、二进制路径、配置路径、是否接入、密钥尾号 | `src/main/local/detect.ts:116-152` |
| 平台版本 / 插件市场 / Cowork 进度 / 更新版本 / 诊断记录 | mock 或纯 UI | `mock.ts:54-123`、`docs/08-api-mapping.md:85-86` |

## 2. 目标与非目标

**目标**

- 用户身份（姓名、邮箱）从真实数据源渲染，不再硬编码。
- `plan` 无可靠来源时**隐藏**，不显示假值。
- 任何数据源失败时优雅降级，不阻塞启动、不抛异常到界面。

**非目标（明确不做，别再往里塞 mock）**

- Cowork 下载进度、插件市场/官方插件市场：无包源、无下载器、无接口（`docs/08-api-mapping.md:85-86`）。
- 平台版本、可升级版本：无接口（`docs/08-api-mapping.md:109`）。
- 每个应用一把独立密钥：平台只有一把主 Key，做不到（`docs/08-api-mapping.md:99`）。
- 重新安装 / 卸载应用：无接口（`docs/08-api-mapping.md:85`）。

## 3. 数据源优先级

```
1. GET /api/v1/consumer/me  → email / name（如后端提供 plan 则一并取）
2. 失败 / 字段缺失 → 本地解码 idToken claims → email / name
3. 都拿不到 → 字段隐藏，界面显示"—"或留空
```

`plan` 不在 idToken 里，只允许来自 `/me`。`/me` 没返回就隐藏整段副标题，不能回落 mock。

## 4. 实施步骤

### P1 新增 `src/main/api/me.ts`

- `fetchMe(options, token)` 调 `GET /api/v1/consumer/me`，复用 `apiRequest`。
- 入参与 `billing.ts` 一致：`ApiClientOptions` + token。
- 返回 `UserProfile { name?: string; email?: string; plan?: string }`。
- 响应字段未知，做**宽松归一化**：`email` / `phone` / `name` / `nickname` / `preferred_username` / `plan` / `subscription` 都尝试读，缺的留 undefined。
- 复用统一 HTTP 日志（方法/路径/状态/耗时/错误码，不记 token）。

### P2 新增 idToken claims 解码 `src/main/auth/claims.ts`

- `decodeIdTokenClaims(idToken?: string): { email?: string; name?: string }`。
- 只做 base64url 解码 payload，**不验签**——token 来自 HTTPS token 端点、已加密落盘，这里只用于展示，不用于授权。
- 解码失败返回空对象，不抛异常。

### P3 主进程解析与 IPC

- 新增 `resolveProfile({ token, idToken }, options)`：入参是已确认可用的 token 与 idToken；令牌刷新复用主进程 `currentAccessToken()`，不重复实现。
- 新增 IPC `auth:profile` → 返回 `{ ok, profile }`，错误码结构化。
- preload 暴露 `window.cpilot.auth.profile()`，`env.d.ts` 补类型。

### P4 渲染层接线

- 新增 `useProfile()` hook，挂载时取一次，失败静默降级。
- `OverviewPage`：姓名/套餐用 profile；`plan` 为空时只显示姓名。
- `SettingsPage`、`Sidebar`：邮箱用 profile。
- 浏览器预览态（无 bridge）保留 mock，规则与现有 `OverviewPage:101-107` 一致。

### P5 测试与验证

- `fetchMe` 单测：正常字段、宽松字段、401、字段全缺。
- claims 解码单测：正常、无 idToken、损坏字符串。
- 全量 `npm test` + `npm run typecheck`。
- 真机验证：重新登录后日志出现 `GET /api/v1/consumer/me 200 … ok`，界面显示真实邮箱/姓名。

## 5. 验收标准

| # | 标准 |
| --- | --- |
| 1 | 已登录状态下，设置页与侧栏邮箱不再是 `kun.li@calfansai.com` 硬编码值 |
| 2 | `/me` 返回 401 或字段缺失时，界面不崩、不显示 mock 假值 |
| 3 | plan 无来源时整段副标题不渲染，不留 `CLAUDE-GPT` 字样 |
| 4 | HTTP 日志能看到 `/api/v1/consumer/me` 的状态与耗时，且不含 token |
| 5 | 全量测试通过、typecheck 通过 |

## 6. 风险与回退

| 风险 | 处理 |
| --- | --- |
| `/me` 需要额外 scope 或返回 403 | 回退 idToken claims；记录错误码到日志 |
| idToken 无 email claim | 界面隐藏邮箱，不猜 |
| `/me` 字段命名与预期不符 | 宽松归一化 + 真机看一次真实 JSON 再补字段 |
| 每次启动都请求 `/me` | 缓存到内存，仅启动/刷新登录态时取一次 |

## 7. 状态

| 步骤 | 状态 |
| --- | --- |
| P1 客户端 | 待做 |
| P2 claims 解码 | 待做 |
| P3 IPC | 待做 |
| P4 UI 接线 | 待做 |
| P5 验证 | 待做 |
