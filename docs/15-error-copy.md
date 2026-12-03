# 15 · 错误文案统一口径

## 一条规则

> 界面上的每一句失败提示都来自 `src/shared/errors.ts` 的 `ERROR_TABLE`，一句错误码只对应一句话。

原始 code（`http_401`、`VERIFY_FAILED`、`API_KEY_REQUIRED`、`no_asset`…）只用于**分支判断与日志**，
不参与拼文案，也不出现在界面上。

## 三层职责

| 层 | 文件 | 做什么 |
| --- | --- | --- |
| 词表 | `src/shared/errors.ts` | `ERROR_TABLE`：code → `{ text, retryable }`；`normalizeErrorCode` 收编历史/上游码；`withErrorCopy` 统一改写失败结果 |
| 主进程 | `src/main/ipc.ts` | `createIpcRegistrar`：所有 `handle()` 注册的 IPC 在返回前过 `withErrorCopy`，抛异常也转成标准失败结构；原始码与技术细节（`detail`）只写日志 |
| 渲染层 | `src/renderer/src/lib/error-copy.ts` | `failureText(result)` 只读 `code` 取文案，`outcomeText(result, 成功文案)` 成功用主进程说明、失败走词表 |

## 新增一个错误码

1. 在 `ERROR_TABLE` 加一行：一句人话（说清发生了什么 + 该怎么办）+ `retryable`。
2. 产生该错误的地方 `return { ok: false, code: 'your_code', detail: 技术细节 }`。
3. 界面不用改：`failureText` 会自动取到新文案。

只改这一处；不要再在页面里写 `代码 ${status}`、`校验失败：${hash}` 这类拼接。

## 边界约定

- `retryable: false`：需要先登录 / 充值 / 改配置，原地点一次没有意义（界面据此决定要不要放「重试」）。
- `detail`：状态码、文件路径、摘要、原始异常文本。跨进程前被剥掉，只留在日志里。
- 上游业务码（如 `billing_account_provisioning`）走 `ALIASES` 映射；认不出来的落 `unknown`，绝不原样透给用户。

## 验收

```bash
# 1. 渲染层不应再有状态码拼接（主进程里只剩日志与 detail 字段）
grep -rn '\${status}\|HTTP \${' src/renderer --include=*.ts --include=*.tsx

# 2. 映射表自身必须干净（无 4xx/5xx、sha256、HTTP 等技术词）
node --test src/shared/errors.test.ts
```
