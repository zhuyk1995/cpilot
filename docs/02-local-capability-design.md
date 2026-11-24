# CPilot · 二期本地能力设计（无后端版）

> 前提：平台接口尚未就绪。本设计把二期拆成"不依赖后端"和"依赖后端"两部分，
> 先做完前者，使产品在没有真实余额数据的情况下也能提供完整核心价值。

## 1. 结论先行

无后端时仍可形成完整闭环，形态是 **BYOK 版 CPilot**：

```
探测本机应用 → 用户粘贴专用密钥 → 安全写入各应用配置 → 启动应用
```

后端就绪后，只需替换两个端点：把"粘贴密钥"换成"自动签发"，把 mock 数字换成真数据。
本地能力层（探测 / 写入 / 保管 / 启动）完全复用，不需要返工。

一句话原则：**先做只读，再做可回滚的写，最后做装包。**

## 2. 本机实测（2026-11-24）

仅记录键名与结构，不记录任何密钥值。

| 目标 | 结果 | 关键结构 |
| --- | --- | --- |
| `~/.local/bin/claude` | 存在，约 362 MB，同目录有 `claude.exe` | 原生安装器产物，不在用户 PATH 之外的常规位置 |
| `~/.claude/settings.json` | 存在，4.6 KB | `modelPicker.options`、`env`（`CLAUDE_CODE_AUTO_MODE_SERVER`、`CLAUDE_CODE_AUTO_COMPACT_WINDOW`） |
| `~/.claude/settings.local.json` | 不存在 | — |
| `~/.claude/backups/` | 已存在 | Claude Code 自身会留备份，可作为先例 |
| `~/.claude.json` | 存在 | 非配置主文件，暂不接管 |
| `~/.codex/config.toml` | 存在，1 KB | `model_reasoning_effort`、`[desktop]`、`[windows]`、`[shell_environment_policy]`、`[shell_environment_policy.set]`、`[mcp_servers.cua_repl]`、`[plugins.*]`、`[marketplaces.*]` |
| `~/.codex/auth.json` | 不存在 | 该机型未走 auth.json 路线 |
| `codex` 命令 | 不在 PATH | 目录存在，说明曾运行过但入口未注册 |

### 由实测得到的三条硬约束

1. **绝不能整文件覆盖。** 真实用户的配置文件里塞满了第三方内容：MCP server 定义、
   插件开关、marketplace 来源、字体大小、沙箱策略。覆盖等于毁掉用户的开发环境。
2. **TOML 不能 parse 后重新序列化。** 会丢注释、重排键序、改写引号风格，
   在 diff 里表现为整文件变更，用户无法审阅。必须做**行级手术**：只替换目标键所在的那一行。
3. **需要写的键极少。** 本机的实际接入方式是
   `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` 两个环境变量，
   分别落在 JSON 的 `env` 对象与 TOML 的 `[shell_environment_policy.set]` 表里。
   受管面越小，出错面越小。

## 3. 四个本地能力模块

### A. 探测 detector（只读，零风险）

- 输入：无
- 输出：`LocalReport`
- 手段：`PATH` 查找 + 已知路径存在性检查 + 配置文件存在性检查（**只判断是否存在与是否含受管键，不读取密钥值**）+ 版本号 `--version`
- 三态：`not_installed` / `installed_unconfigured` / `configured`
- 失败模式：命令超时、权限不足、文件被占用 → 一律降级为 `unknown`，不阻塞其他目标

### B. 写入 writer（有风险，必须可回滚）

见 §5 写盘协议。这是整个二期唯一可能造成数据破坏的模块，单独成文件、单独测试。

### C. 密钥保管 vault

- 密钥只存在主进程内存 + `safeStorage` 加密后的磁盘文件（`userData/vault.bin`）
- 渲染层只允许拿到 `{ configured, fingerprint }`，`fingerprint` 为末 4 位
- 禁止：进日志、进 DevTools、进崩溃上报、进 renderer state

### D. 启动 launcher

- `spawn` 对应终端并运行 CLI，而不是 `shell.openPath`
- Windows 优先 `wt.exe`，回退 `cmd.exe /k`；macOS 用 `open -a Terminal`
- 启动前用探测器确认可执行文件路径，避免"点开闪退"

## 4. IPC 契约（草案）

| 通道 | 方向 | 入参 | 返回 |
| --- | --- | --- | --- |
| `local:detect` | invoke | — | `LocalReport` |
| `local:diff` | invoke | `{ targetId, baseUrl }` | `FileDiff[]`（不写盘，供用户预览） |
| `local:apply` | invoke | `{ targetIds, baseUrl }` | `{ ok, backupId, diff } \| { ok:false, error }` |
| `local:revert` | invoke | `{ backupId }` | `{ ok, restored }` |
| `vault:set` | invoke | `{ key }` | `{ ok, fingerprint }` |
| `vault:status` | invoke | — | `{ configured, fingerprint }` |
| `vault:clear` | invoke | — | `{ ok }` |
| `app:launch` | invoke | `{ targetId }` | `{ ok, pid }` |

所有通道返回结构化错误码，不用抛异常穿过 IPC（Electron 会把异常序列化成一坨字符串）。

## 5. 写盘协议（硬规则，逐条不可省）

1. **读取**：若文件不存在则按空模板；若解析失败立即中止，不做任何补救性猜测
2. **计算变更**：只针对白名单键，产出 `FileDiff[]`（before / after / 行号）
3. **备份**：`userData/backups/<ISO时间>-<targetId>/` 下存原文件副本 + `meta.json`（原路径、哈希、时间、受管键快照）
4. **写入**：同目录写临时文件 → `fsync` → `rename` 原子替换（避免写一半断电留下半截文件）
5. **校验**：重新读取并解析，比对受管键的值、确认文件非空、确认受管段之外的行**逐字节未变**
6. **收尾**：成功则把 `backupId` 记入 manifest；任一步失败则用备份还原原文件并返回错误
7. **权限**：写入后保持 `0600`（内容含密钥）；Windows 上至少确保不继承宽泛 ACL
8. **幂等**：重复 apply 相同 `baseUrl` 不产生新备份、不产生重复行

行级写入的实现要点（TOML）：定位 `[section]` 头 → 在段内匹配 `KEY =` 行做原地替换 →
键不存在则在段末插入一行 → 段不存在则追加段头与内容。全程只改动目标行。

## 6. 受管目标注册表

```ts
type Target = {
  id: string                 // 'claude-code'
  label: string              // 'Claude Code'
  detect: { binary?: string[]; paths?: string[] }
  config: {
    path: string             // 支持 ~ 展开与 %APPDATA% 等变量
    format: 'json' | 'toml'
    shape: 'json-pointer' | 'toml-table'   // 决定用哪种编辑器
    pointer: string          // '/env' 或 'shell_environment_policy.set'
  }
  envKeys: { baseUrl: string; token: string }
}
```

白名单键仅：`ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`。
OpenAI / Codex 侧的 auth 方式待实测后补入，不猜测。

## 7. 界面落点

- `AppCard` 状态行由硬编码改为探测器输出：「未安装」/「已安装 · 未接入」/「已接入 · 尾号 ab12」
- 「管理」页从占位改为：状态 + 一键接入 + 查看变更（diff）+ 回滚到接入前
- 设置页增加：备份列表、当前 base URL、清除本地密钥
- 概览页余额区在无后端时显示「未接入账单 · 仅本地用量」，不编造假数字

## 8. 交付顺序

| 切片 | 内容 | 风险 | 验收方式 |
| --- | --- | --- | --- |
| S1 | detector + 只读 IPC + 卡片三态 | 无 | 卡片正确显示本机真实状态 |
| S2 | vault + 手动填密钥 + 掩码显示 | 低 | 重启后仍在，DevTools 里搜不到明文 |
| S3 | diff + apply + revert（含 TOML 行级编辑） | 中 | 写入后 `claude` 可用；revert 后文件哈希与备份一致 |
| S4 | launcher（spawn 终端） | 中 | 点「打开」能起终端并进入 CLI |
| S5 | provider 抽象（mock → 异步）+ 加载/错误态 | 低 | 接口到位后页面无需改动 |

S1 与 S2 可以并行，S3 依赖前两者，S5 独立、随时可做。

## 9. 未决项

1. **Codex/OpenAI 侧的落点**：本机走的是 `shell_environment_policy.set`，
   但官方推荐的 `codex login` 是否写 `auth.json` 需实测一次（可在一台干净机器上装完即看）。
2. **是否允许自定义 base URL**：决定「一键接入」是单按钮还是表单。
3. **已有配置的冲突策略**：默认「先展示 diff 再写」，还是「静默合并 + 事后可回滚」。
4. **多账号**：同一台机器切换两个平台账号时，密钥是覆盖还是按账号建档案。
5. **文件锁**：用户同时用编辑器改 `settings.json` 时的并发竞态。
6. **卸载**：卸载程序是否要把受管键清掉（我倾向"清掉并提示已清理"）。
