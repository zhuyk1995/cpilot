# CPilot

给平台用户用的桌面客户端。**装好、登录一次，本机已安装的 Claude / ChatGPT / Claude Code 自动完成接入配置，打开就能用。**

目标用户不是开发者：不需要改配置文件、不需要填密钥、不需要知道「网关地址」是什么。

当前版本 **0.1.7**。Windows 为主力交付平台（x64 / ia32 / arm64），macOS 出 x64 与 arm64 两个包但还没有真机验收（见 [docs/14](docs/14-macos-support.md)）。

---

## 解决的问题

| 用户原来要做的 | CPilot 之后 |
| --- | --- |
| 找官网下载安装包（国内经常打不开） | 首启向导里直接下载安装，装完自动检测 |
| 手动改 `settings.json` / `config.toml` 填网关和密钥 | 登录后自动写入，备份 → 原子写 → 回读校验，失败回滚 |
| 分不清哪个模型、哪个 Key 生效 | 概览与详情页只显示「已就绪 · 版本」「已接入 · 模型」 |
| 应用更新后不知道怎么升级 | 托盘常驻，自动检查并提示更新，覆盖安装不动配置 |

---

## 核心能力

| 能力 | 说明 |
| --- | --- |
| 首次启动向导 | 检查本机 → 勾选应用（默认勾好）→ 一键下载安装（可跳过）→ 登录后自动配置 |
| 本机检测 | 两阶段：首屏先吃快照（百毫秒级），后台再查系统清单（注册表 / AppX / PWA / PATH） |
| 自动配置 | 登录后把网关地址与主 Key 写进已安装应用；串行队列，已接入的不覆盖 |
| 应用管理 | 打开、安装、重启、卸载；能否下载由平台清单 `apps.json` 决定 |
| 用量看板 | 余额、消耗趋势、模型分布、请求明细；按 `sourceApp` 归因 |
| 自动更新 | 启动即查 + 每 3 分钟一次；同一版本只提示一次 |
| 托盘常驻 | 关窗口不退出；余额告警、更新提醒在托盘完成 |

支持的应用：Claude 桌面端、ChatGPT 桌面端、Claude Code（CLI）、DeepSeek 桌面端、Loop、AIGC Studio。

---

## 快速开始

```bash
npm install          # Node 22+，Windows 需能访问 npm
npm run dev          # 开发模式（electron-vite）
npm test             # 385 个用例，纯 node --test，不依赖 Electron
npm run typecheck    # 主进程与渲染层两套 tsconfig
npm run build        # typecheck + 打包到 out/
```

出安装包（本机只能出 Windows 包，macOS 包必须由 CI 的 macOS runner 出）：

```bash
npm run release:win                  # 三个架构全出（x64 / ia32 / arm64），并生成 latest.json
npm run release:win -- --arch x64    # 只出本机架构，验证时省两次打包
npm run release:win -- --release     # 用 package.json 当前版本出正式版
```

> 打 tag 即出全套制品：`.github/workflows/release.yml` 在 `v*` tag 推送时
> 用 windows-latest 出 x64 / ia32 / arm64 三个 exe、macos-latest 出 x64 / arm64 两个 dmg，
> 汇总生成 `latest.json` 并建 GitHub Release。
> 只出单个架构时不要再传 `-c.electronDist=node_modules/electron/dist`：那个目录只含宿主架构运行时。
> 本机快速出 x64 包用 `npm run dist:win:x64`。

---

## 架构

```
┌──────────── 渲染层 React 19 + Tailwind v4 ────────────┐
│  页面：登录 / 首启向导 / 概览 / 应用详情 / 设置        │
│  只做展示与交互，所有写操作都经 IPC                     │
└───────────────────────┬──────────────────────────────┘
                        │ contextBridge 白名单（window.cpilot）
┌───────────────────────┴──────────────────────────────┐
│  主进程 Electron 43（最后支持 ia32 的大版本）           │
│  local/   检测、配置读写、备份回滚、自动配置、图标      │
│  install/ 清单解析、平台分流、下载安装                  │
│  update/  清单拉取、下载校验、拉起安装器                │
│  auth/    登录回环、claims、保险箱（safeStorage）      │
│  api/     平台接口（me / models / usage / billing）    │
└──────────────────────────────────────────────────────┘
```

关键边界：

- **渲染层拿不到 Node 能力**，只能调 `window.cpilot.*` 暴露的方法（见 `src/preload/index.ts`）。
- **密钥不进日志、不落明文**：`%APPDATA%/CPilot/vault.bin` 由 `safeStorage` 加密。
- **写配置一律可回滚**：先备份，再原子替换，最后回读校验；任何一步失败都还原。

---

## 目录结构

```
src/
  main/                主进程
    local/             本机能力：探测、配置、备份、图标、进程
    install/           安装包清单与下载安装
    update/            版本检查与差量清单
    api/  auth/        平台接口与登录
    dashboard.ts       用量看板聚合
    index.ts           IPC 注册、窗口与托盘、启动任务排队
  preload/             contextBridge 白名单
  renderer/src/        React 界面
    pages/             五个页面
    components/        layout / ui / overview / settings
    lib/               hooks 与纯函数
  shared/              两侧共用的纯类型与纯函数（含单测）
scripts/               版本号、清单、图标提取、本地探测探针
build/                 打包资源：图标、安装源清单、更新源地址、NSIS 脚本
docs/                  设计与决策记录（见下方索引）
```

---

## 配置落点

CPilot 只写这几个地方，其余一概不碰：

| 应用 | 文件 | 受管键 |
| --- | --- | --- |
| Claude Code | `~/.claude/settings.json` | `env.ANTHROPIC_BASE_URL`、`env.ANTHROPIC_AUTH_TOKEN`、`model` |
| ChatGPT | `~/.codex/config.toml` | `[model_providers.OpenAI].base_url`、`[shell_environment_policy.set].OPENAI_API_KEY` |
| Claude 桌面端 | `%LOCALAPPDATA%\Claude-3p\configLibrary\<appliedId>.json` | `inferenceGatewayBaseUrl`、`inferenceGatewayApiKey` |
| DeepSeek / Loop / AIGC Studio | — | 不代写，模型与密钥在应用内填写 |

设置页「恢复本机配置」按备份逐项还原；Windows 卸载时会先跑一次还原钩子（`build/installer.nsh`）。

---

## 更新机制

- 清单地址写在 `build/update-feed.txt`，打包进 `resources/`，改地址不用重新出包。
- 当前：`https://share.callfansai.com/cpilot/latest.json`，**安装包与清单必须放在同一目录**。
- 客户端：启动即查一次，之后每 3 分钟一次；同一版本只弹一次，结论不变不重复写日志。
- 手动检查在设置页，走 `force` 绕过 60 秒节流。

上传后自检：

```bash
curl -I https://share.callfansai.com/cpilot/CPilot-Setup-0.1.7-x64.exe
# 期望 200，且 Content-Length 与 latest.json 的 size 一致
```

---

## 自检与调试

| 场景 | 命令 / 位置 |
| --- | --- |
| 单元测试 | `npm test`（385 用例） |
| 类型检查 | `npm run typecheck` |
| 本机探测（不启图形界面） | `npm run probe:detect`，可加 `-- --restart loop` |
| 主进程日志 | 设置页「打开日志文件夹」，按天一个文件 |
| 崩溃记录 | `%TEMP%\cpilot-crash.log` |
| 界面截图回归 | `.preview/`（headless Chrome + CDP，注入 `window.cpilot` mock） |

权限与数据：应用不需要管理员权限（NSIS per-user 安装），所有写入都在用户目录内。

---

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [docs/02](docs/02-local-capability-design.md) | 本地能力设计：检测、配置写入、回滚 |
| [docs/05](docs/05-feature-requirements.md) | 功能需求与实施计划 |
| [docs/08](docs/08-api-mapping.md) | 平台 API ↔ 界面字段映射 |
| [docs/10](docs/10-update-detection.md) | 版本感知与更新链路 |
| [docs/11](docs/11-update-hosting.md) | 分发布署手册（国内 HTTPS 静态目录） |
| [docs/12](docs/12-pilot-ux-audit.md) | 小白化改造：问题清单与落地记录 |
| [docs/14](docs/14-macos-support.md) | macOS 平台分流与预演结论 |
| [CHANGELOG.md](CHANGELOG.md) | 每个正式版的用户可见改动 |

---

## 已知限制

- **安装包未签名、未公证**：首次运行会有 SmartScreen 提示；macOS 需右键「打开」或 `xattr -cr`。
- **一键下载覆盖 DeepSeek / ChatGPT / Loop / AIGC Studio**：Claude 桌面端与 Claude Code 的官方安装包按地区分发（国内域名不可达），保持「去官网安装」并如实说明原因。
- **DeepSeek 直链没有 SHA256**：官网只提供 `latest` 路径，内容随版本变化；下载后按响应长度校验，不做摘要核对。
- **ChatGPT 走微软商店分发的 MSIX（约 700MB）**：版本与摘要每次启动从商店目录核对；`Add-AppxPackage` 依赖系统已具备框架包。
- **macOS 卸载不做配置还原**：卸载钩子是 NSIS 专属，mac 需另做实现。
- **AIGC Studio 的界面图标还是占位图**：本机未安装、GitHub 直链国内不可达，无法从 exe 提取官方图标。
- **用量看板依赖平台接口**：接口未返回的字段（累计 Token / 请求数）直接不显示，不做占位。
- **DeepSeek 桌面端只做安装与检测**：模型与密钥在应用内自己填，CPilot 不代写配置（`SELF_MANAGED_TARGETS`）。

---

## 约定

- 提交信息用中文，`feat|fix|chore(scope): 一句话`，正文写「为什么」而不是「改了什么」。
- 界面文案面向非技术用户：不出现「网关」「provider 配置」「探测」这类词。
- 新增配置写入必须走 `local/access.ts`（备份 + 原子写 + 回读校验 + 失败回滚），不要在别处直接写文件。
- 品牌名统一从 `src/renderer/src/brand.ts` 取，不在组件里硬编码。
