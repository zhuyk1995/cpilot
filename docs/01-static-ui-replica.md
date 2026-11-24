# CPilot 桌面客户端 · 一期静态 UI 复刻

## 1. 需求范围

一期目标：复刻参考产品（AI Pilot）的桌面端界面，产出可在 Windows / macOS 安装的 Electron 应用骨架。

- 已实现：无边框窗口与自绘标题栏、登录页、概览页、设置页、应用详情占位页、Win/macOS 打包配置。
- 不做：真实登录态、后台接口调用、平台官网跳转、专用密钥创建、Claude/ChatGPT/Claude Code 本机安装与配置（均放到二期）。
- 数据：全部来自 `src/renderer/src/data/mock.ts`，页面不内联业务数字。

## 2. 技术选型

| 层 | 选择 |
| --- | --- |
| 壳 | Electron 45（`frame:false`；macOS 使用 `titleBarStyle:hiddenInset` + 红绿灯） |
| 构建 | electron-vite 6（main / preload / renderer 三段） |
| UI | React 19 + TypeScript（strict） |
| 样式 | Tailwind CSS v4 + `@theme` 设计令牌 |
| 路由 | react-router-dom 7，HashRouter（`file://` 下可用） |
| 图标 | lucide-react |
| 图表 | 自绘 SVG（无图表库） |
| 打包 | electron-builder 26（Windows NSIS / macOS dmg） |
| 图标生成 | sharp：`scripts/gen-icon.mjs` → `build/icon.png` |

## 3. 目录与职责

```
src/main/index.ts           BrowserWindow、窗口控制 IPC、[main]/[ipc] 日志
src/preload/index.ts        contextBridge 暴露 window.cpilot.{platform, win}
src/renderer/src/
  App.tsx                   路由表：/login /overview /apps/:id /settings
  brand.ts                  产品名、平台名/域名、版本（改名只动这里）
  data/mock.ts              唯一数据出口（二期替换为 API client）
  styles/index.css          设计令牌、滚动条、拖拽区、Toast 动画
  components/layout/        TitleBar / Sidebar / PageShell
  components/ui/            Button / Input / Segmented / Toast / Card
  components/login/         ArchDiagram（拱形示意图）
  components/overview/      AppCard / StatsGrid / CostChart / ModelDistribution
  pages/                    LoginPage / OverviewPage / SettingsPage / AppDetailPage
```

## 4. 设计令牌

| 类别 | 值 |
| --- | --- |
| 背景 | `#F5F2EC` |
| 卡片 | `#FFFFFF`，描边 `#EAE4DA`，圆角 18px |
| 主文字 / 次文字 / 弱文字 | `#14120F` / `#7A7368` / `#A39B8F` |
| 强调橙 / 拱形密钥段 | `#C25A31` / `#AC4720` |
| 青绿（在线点） | `#2E9E7E` |
| 分段轨道 / 输入底 | `#EFEAE1` / `#FBF9F5` |
| 主按钮 | 底 `#14120F`、字 `#FFF`、全圆角 |
| 窗口 | 默认 1200×820，最小 1040×700，标题栏 40px |
| 布局 | 侧栏 240px（胶囊 180px），内容内边距 32px |

## 5. 页面与组件映射

- 登录页：`LoginPage` = `TitleBar` + `ArchDiagram` + 大标题/说明 + `Card`（`Input`×2、`Button`、两条下划线链接）+ `Toast`（退出登录后显示 4s）。
- 概览页：`PageShell`（`TitleBar` + `Sidebar`）+ `AppCard`×2（ChatGPT、Claude Code）+ 余额区（`Segmented` 此电脑/整个账号；刷新更新「更新于 HH:mm」）+ `StatsGrid` + 脚注 + `CostChart` + `ModelDistribution`。
- 设置页：账号、版本、退出登录（跳回 `/login` 并带 Toast）。
- 应用详情：`/apps/:id` 占位，说明安装与配置在下一期。

静态范围内的交互：登录按钮跳转概览；侧栏路由切换与激活态；分段控件切换两套 mock 数据；刷新按钮更新时间；退出登录回登录页并显示 Toast；窗口最小化/最大化/关闭（IPC）。

## 6. mock 数据结构

`UsageSnapshot`（余额、今日/本月费用与请求、Token、累计）、`AppInfo`、`ModelCost`、`CostPoint`、`OverviewData`。`getMockOverview(scope, updatedAt)` 返回 `device` / `account` 两套数据。

二期接入时保持返回结构不变，把同步函数改为异步 API client 即可。

## 7. 命令

| 命令 | 说明 |
| --- | --- |
| `npm install` | 安装依赖（已配置 npmmirror） |
| `npm run dev` | 开发模式（Electron + HMR） |
| `npm run typecheck` | 类型检查（0 error 为通过） |
| `npm run build` | 类型检查 + 产出 `out/` |
| `npm run gen:icon` | 生成 `build/icon.png`（1024×1024） |
| `npm run dist:win` | 产出 `release/*.exe`（NSIS，x64） |
| `npm run dist:mac` | 产出 `release/*.dmg`（x64 + arm64，需在 macOS 上执行） |

> 首次安装若提示 `Error: Electron uninstall`，执行：`$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'; node node_modules/electron/install.js`。

## 8. 测试方案与观察指标

### 8.1 测试场景与预期

| 场景 | 操作 | 预期指标 |
| --- | --- | --- |
| 启动 | `npm run dev` | 窗口 1200×820 打开，落在 `/login`，标题 `CPilot | Claude + GPT` |
| 登录跳转 | 输入任意邮箱/密码，点「登录」 | 路由变为 `#/overview`，概览完整渲染 |
| 侧栏导航 | 依次点击 5 个导航项 | 激活胶囊切换，应用项显示青绿点，`/apps/:id` 与 `/settings` 可达 |
| 分段控件 | 在概览切换「此电脑 / 整个账号」 | 余额不变、费用/Token/图表两套数值切换 |
| 刷新 | 点击「更新于 …」右侧刷新图标 | 时间更新为当前 `HH:mm` |
| 退出登录 | 设置页点击「退出登录」 | 回到登录页并显示深色 Toast，4s 后消失 |
| 窗口控制 | 最小化 / 最大化 / 还原 / 关闭 | 均生效；最大化后图标切换为「还原」 |
| 最小尺寸 | 缩放至 1040×700 | 无横向滚动条，卡片不溢出，状态行可省略 |
| 打包安装 | `npm run dist:win` → 安装 exe | 安装完成可启动，界面与开发模式一致 |

### 8.2 日志关键字（用于排查）

| 关键字 | 来源 | 含义 |
| --- | --- | --- |
| `[main] app ready` | 主进程 | 应用启动，附带版本号 |
| `[main] window ready` | 主进程 | 窗口首帧可显示，附带平台与尺寸 |
| `[main] loading dev renderer` / `loading packaged renderer` | 主进程 | 渲染入口来源 |
| `[ipc] minimize/maximize/close` | 主进程 | 自绘窗口控制按钮触发的 IPC |
| `[renderer] login submitted` | 渲染进程 | 登录按钮提交（一期不校验） |
| `[renderer] usage refreshed` | 渲染进程 | 刷新用量，附带 scope 与时间 |
| `[renderer] open app` / `api key login requested` / `open platform website` | 渲染进程 | 占位按钮点击 |

### 8.3 回归检查清单

- [ ] `npm run typecheck` 无 error，`npm run build` 成功。
- [ ] 页面无横向滚动条；1024×680 与 1200×820 下卡片、图表不变形。
- [ ] 登录页拱形图五段完整（Claude / Cowork / 密钥 / Claude Code / ChatGPT），密钥段为橙色。
- [ ] 概览仅两张应用卡，侧栏与卡片版本号一致。
- [ ] 金额格式统一 `$x,xxx.xx`，数字使用等宽数字（tabular）。
- [ ] 无中文缺字、无重复品牌文案（标题栏与侧栏不重复展示品牌）。
- [ ] 打包后 `file://` 加载正常，路由可直接通过 hash 访问。

## 9. 风险与后续

- macOS 安装包需在 macOS 构建；一期未做代码签名/公证，首次打开会有 Gatekeeper 提示。
- Windows 未签名，SmartScreen 可能提示；正式发布前需配置证书。
- 二期：真实接口（登录、余额、用量、模型分布）、登录态持久化（safeStorage）、官网跳转、专用密钥创建、应用安装与配置、自动更新。
