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

## 3. 参考产品详情页实测（截图）

概览卡的"已就绪 · 版本号"只是入口，真正的信息密度在详情页。逐块拆解：

| 区块 | 内容 | 隐含能力 |
| --- | --- | --- |
| 标题行 | `已就绪 · 26.1007.2314` + `重新检测` | 探测可按需重跑，不是只跑一次 |
| 标签行 | `平台版本` / `ChatGPT 桌面版 26.1007.2314` / `已接入 claude-gpt` | 区分"平台分发版本"与"上游官方版本" |
| 专用密钥与接入配置 | `已配置 · 密钥尾号 1b1e`；分组 `GPT（倍率 1）`；密钥名 `AI Pilot · ChatGPT · DESKTOP-BKSPKHM · 4cf0b2`；默认模型 `GPT-6.1 Sol` | 密钥命名 = 产品·应用·设备名·短哈希；分组/倍率/模型来自后端 |
| 桌面版 | `平台版本` `已安装 26.1007.2314` | 桌面端版本读安装包元数据 |
| 中文界面 | 可选，已在桌面创建快捷方式，已开启 | 不改应用本体，靠快捷方式引导 |
| 管理 | `恢复` / `重新安装` | 配置层与应用层分离，各自可回滚 |

### 三条结论

1. **"ChatGPT"是桌面端，且是平台自己分发的安装包**（`平台版本` 标签）。
   所以"重新安装"不是装官方版，而是换成平台包——这条依赖后端提供下载地址。
   同时也解释了 `26.1007.2314` 这种日期式版本号：平台自己的构建号。
2. **冲突策略是"事后恢复"，不是"事前 diff 确认"。**
   产品形态是：直接写入，然后在「管理」里提供一键恢复。
   这与我 §6 的备份 + manifest 完全一致，但**取消了写入前的确认弹窗**——
   体验上更顺，代价是用户第一次接入时不知道改了什么。建议保留一个"查看变更"入口作为折中。
3. **三件事必须分开回滚**：接入配置、应用本体、附加项（中文界面）。
   粒度混在一起就会出现"想撤回配置结果把应用卸了"。

## 4. 四个本地能力模块

### A. 探测 detector（只读，零风险）

- 输入：无
- 输出：`LocalReport`
- 手段：`PATH` 查找 + 已知路径存在性检查 + 配置文件存在性检查（**只判断是否存在与是否含受管键，不读取密钥值**）+ 版本号 `--version`
- 三态：`not_installed` / `installed_unconfigured` / `configured`
- 失败模式：命令超时、权限不足、文件被占用 → 一律降级为 `unknown`，不阻塞其他目标

### B. 写入 writer（有风险，必须可回滚）

见 §6 写盘协议。这是整个二期唯一可能造成数据破坏的模块，单独成文件、单独测试。

### C. 密钥保管 vault

- 密钥只存在主进程内存 + `safeStorage` 加密后的磁盘文件（`userData/vault.bin`）
- 渲染层只允许拿到 `{ configured, fingerprint }`，`fingerprint` 为末 4 位
- 禁止：进日志、进 DevTools、进崩溃上报、进 renderer state

### D. 启动 launcher

- `spawn` 对应终端并运行 CLI，而不是 `shell.openPath`
- Windows 优先 `wt.exe`，回退 `cmd.exe /k`；macOS 用 `open -a Terminal`
- 启动前用探测器确认可执行文件路径，避免"点开闪退"

## 5. IPC 契约（草案）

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

## 6. 写盘协议（硬规则，逐条不可省）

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

## 7. 受管目标注册表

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

## 8. 界面落点

- **概览卡状态行（已实现）**：`未安装` / `已就绪 · 2.1.328` / `检测中…`，数据来自 `local:detect`
- **详情页（已实现，本地数据版）**：
  - 标题行：聚合状态 + `重新检测`
  - 标签行：`本机安装` / `应用名 + 版本` / `已接入 · 尾号 ab12`
  - 安装状态三行：专用密钥与接入配置（含配置文件路径）、应用本体（含可执行文件路径）、中文界面（可选，待接入）
  - 管理两行：`恢复`（无备份时禁用）、`重新安装`（待后端提供平台包）
- **详情页还缺三项，且必须来自后端**：密钥名称（产品·应用·设备名·短哈希）、分组与倍率、默认模型。
  无后端时**整块隐藏**，不做占位假数据。
- **设置页**：备份列表、当前 base URL、清除本地密钥
- **概览余额区**：无后端时显示「未接入账单」，不编造余额

## 9. 交付顺序

| 切片 | 内容 | 风险 | 状态 |
| --- | --- | --- | --- |
| S1 | 概览只读探测 + 卡片状态行 | 无 | **已交付**（实机 81ms） |
| S2 | 详情页本地数据版（状态/路径/指纹/禁用态） | 无 | **已交付** |
| S3 | vault + 手填密钥 + 指纹持久化 | 低 | 待做 |
| S4 | apply / revert（JSON env + TOML 行级手术） | 中 | 待做 |
| S5 | 重新安装（平台分发包下载与替换） | 高 | 阻塞于后端 |
| S6 | launcher（spawn 终端启动 CLI） | 中 | 待做 |
| S7 | 中文界面（桌面快捷方式引导） | 低 | 待做 |
| S8 | provider 抽象（mock → 异步）+ 加载/错误态 | 低 | 待做 |

S6、S7、S8 都不依赖后端；S5 完全阻塞于后端。

## 10. 未决项

1. **Codex / OpenAI 侧的落点**：本机是 `shell_environment_policy.set`，
   但官方 `codex login` 是否写 `auth.json` 需在干净机器实测一次。
2. **是否允许自定义 base URL**：决定接入是单按钮还是表单。
3. **平台安装包从哪来、如何校验**：S5 的前置，需后端给下载地址与签名。
4. **恢复的粒度**：整文件还原，还是只撤受管键。我倾向"只撤受管键 + 保留备份文件"，
   否则用户接入期间做的其他配置改动会被一起还原掉。
5. **中文界面的实现细节**：`.lnk` 传参数，还是切语言环境变量？两者对上游版本的兼容性不同。
6. **多账号**：同一台机器切换两个平台账号时，密钥是覆盖还是按账号建档案。
7. **文件锁**：用户同时用编辑器改 `settings.json` 时的并发竞态。
8. **卸载**：卸载程序是否要清掉受管键（倾向"清掉并提示已清理"）。
