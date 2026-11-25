> **已过期（2026-11-25）**：本文是最初的原始方案，仅作历史参考。现行范围见 `docs/01-static-ui-replica.md`，需求见 `docs/05`，任务见 `docs/03`。

# CPilot 桌面客户端 · 一期「静态 UI 复刻」实施方案

## 1. 概述（Summary）

复刻参考产品（AI Pilot）桌面客户端的界面，产出一个可在 Windows / macOS 安装运行的桌面应用骨架，名称暂定 **CPilot**。

一期范围（已与你确认）：**仅静态 UI 复刻** —— 像素级还原「登录页」与「概览页」，含窗口外框、侧边栏、卡片、图表；所有数据来自本地 mock 模块，**不接后台接口、不做登录态持久化、不下载/安装本机应用、不创建专用密钥**。同时把 Win/macOS 打包链路准备好，后续替换真实接口时只改数据层。

主要交付物：

- 可 `npm run dev` 直接运行的 Electron 应用（Windows 本机验证）
- 登录页、概览页、设置页（轻量）、应用详情占位页
- `electron-builder` 配置：Windows NSIS 安装包 + macOS dmg/zip（mac 产物需在 macOS 上构建）
- 设计令牌（颜色/字号/圆角/阴影）与可复用组件
- 需求文档 `docs/01-static-ui-replica.md`（含「测试方案与观察指标」）

## 2. 当前状态分析（Current State Analysis）

| 项 | 结论 |
| --- | --- |
| 工作目录 | `d:\temp_20261124_01`，**完全为空**，无既有代码、无约定可继承 |
| 版本管理 | 未初始化 git 仓库（一期不主动提交，除非你要求） |
| 运行环境 | Node `v24.14.1`、npm `11.11.0`，registry 已指向 `https://registry.npmmirror.com`（安装速度快） |
| 参考截图 | 1024×680 内容区、米色底 + 白卡、黑色主按钮、橙色强调、无边框窗口 + 右上角最小化/最大化/关闭 |
| 外部依赖 | 后台接口稍后提供 → 一期用 mock，预留单点数据出口 |

参考截图拆解（作为复刻基准）：

**登录页**
- 顶部深色胶囊 Toast（居中偏左）：`已退出登录，各应用中的接入配置已移除，专用密钥已删除。`
- 左侧 hero（约 55%）：拱形/环状 SVG 示意图（黑色弧段：Cowork、Claude、ChatGPT；虚线弧：密钥、Claude Code）+ 基线；小标 `CLAUDE · CHATGPT · CLAUDE CODE`；三行超大黑体标题「一次登录，完成全部应用的安装与配置」；灰色说明段落。
- 右侧白色圆角登录卡（约 452px 宽）：标题「登录 claude-gpt 账号」、副标题、邮箱（已填 `kun.li@calfansai.com`）、密码（带眼睛切换，聚焦橙色描边）、黑色「登录」胶囊按钮、`使用 API 密钥登录`、`没有账号或忘记密码？前往平台官网`。

**概览页**
- 侧边栏（约 248px）：顶部 logo + `CPilot | Claude + GPT`；导航 概览 / Claude / ChatGPT / Claude Code（后三项带青绿状态点）/ 设置；底部用户邮箱。
- 内容区：页面标题「概览」；两张应用卡（图标、名称、`已就绪 · 版本号`、`管理` 描边按钮、`打开` 黑底按钮带 ↗）。
- 余额区：`李坤 · CLAUDE-GPT` 小标 → 大号金额 `$3,826.12`（46px 左右，tabular 数字）；右上角胶囊分段控件 `此电脑 / 整个账号`；其下右对齐「更新于 16:12」+ 刷新图标。
- 四宫格统计卡（一个白卡内竖线分隔）：今日费用 $73.89 / 866 次请求；本月费用 $1,173.88 / 按本月日均估算，余额约可用 78 天；今日 Token 用量 2.41 亿 / 含输入、输出和缓存；累计费用 $1,173.88 / 33.3 亿 Token · 11,865 次请求。
- 灰色脚注：`整个账号：包括所有电脑上的 CPilot 专用密钥，以及您在平台官网创建的其他 API 密钥。`
- 底部两栏：左「近 30 天费用」折线/面积图（合计 $1,173.88，Y 轴 $1000 / $500 两条细网格）；右「模型费用分布 · 近 30 天」横向条形列表（Claude Opus 5.5 $751.61 橙、Claude Sonnet 5.5 $421.99 青、GPT-6.1 Sol $0.17 黑/灰）。

## 3. 命名与品牌（暂定，后续可替换）

| 项 | 取值 |
| --- | --- |
| 产品展示名 | **CPilot**（窗口标题 `CPilot | Claude + GPT`，与参考一致的结构） |
| npm 包名 / 目录 | `cpilot`（脚手架直接建在 `d:\temp_20261124_01` 根目录） |
| appId | `com.cpilot.desktop` |
| 品牌色 | 橙 `#C25A31`（logo、图表、聚焦描边） |
| 平台账号域 | 一期文案沿用参考的 `claude-gpt.cc` 占位，接口提供后统一改为你的平台域（集中在一处常量，便于替换） |

## 4. 技术选型（已确认 Electron 方向）

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 壳 | Electron（最新稳定版） | 无边框窗口、系统级能力，与参考观感一致；后续二期做本机安装/写配置最顺 |
| 构建 | `electron-vite` | 一套配置同时构建 main / preload / renderer，HMR 体验好，TypeScript 开箱 |
| UI | React 19 + TypeScript（strict） | 组件化复刻、后续接真实接口改动小 |
| 样式 | Tailwind CSS v4（`@tailwindcss/vite`）+ CSS 变量设计令牌 | 精确控制像素与圆角；令牌集中在 `tokens.css` |
| 路由 | `react-router-dom` v7，**HashRouter** | `file://` 下稳定，打包后可直接工作 |
| 图标 | `lucide-react` | 线性图标风格与参考接近，不额外引入图标字体 |
| 图表 | **自绘 SVG**（不引入图表库） | 参考图只需折线+面积+网格，自绘可像素级还原且无依赖 |
| 字体 | 系统字体栈（`-apple-system` / `Segoe UI` / `PingFang SC` / `Microsoft YaHei`） | 离线可用，不下载 webfont；数字加 `tabular-nums` |
| 打包 | `electron-builder` | 一次配置出 Windows NSIS + macOS dmg |
| 图标生成 | devDependency `sharp` + `scripts/gen-icon.mjs` | 从 SVG 品牌图形生成 `build/icon.png`(1024)，供各平台转换 |

## 5. 目录结构

```
d:\temp_20261124_01\
├─ package.json                     # scripts: dev / build / typecheck / dist:win / dist:mac / gen:icon
├─ electron.vite.config.ts          # main/preload/renderer 三段构建 + tailwind 插件
├─ electron-builder.yml             # appId、nsis/dmg、产物目录 release/
├─ tsconfig.json / tsconfig.node.json / tsconfig.web.json
├─ build/icon.png                   # 由 scripts/gen-icon.mjs 生成（资源，后续可换成正式设计）
├─ scripts/gen-icon.mjs
├─ docs/01-static-ui-replica.md     # 设计说明 + 测试方案与观察指标
└─ src/
   ├─ main/index.ts                 # BrowserWindow（frame:false）、窗口控制 IPC、日志
   ├─ preload/index.ts              # contextBridge 暴露 window.cpilot.win / platform
   └─ renderer/
      ├─ index.html
      └─ src/
         ├─ main.tsx                # HashRouter 挂载
         ├─ App.tsx                 # 路由表：/login /overview /apps/:id /settings
         ├─ styles/index.css        # @import "tailwindcss" + @theme 令牌 + 基础样式
         ├─ styles/tokens.ts        # 颜色常量的 TS 镜像（供 SVG/内联样式复用）
         ├─ data/mock.ts            # 唯一数据出口（二期替换为 API client）
         ├─ types.ts                # Account / AppInfo / UsageStats / ModelCost 等类型
         ├─ components/layout/TitleBar.tsx
         ├─ components/layout/Sidebar.tsx
         ├─ components/layout/PageShell.tsx
         ├─ components/ui/Button.tsx / Input.tsx / Segmented.tsx / Toast.tsx / Card.tsx
         ├─ components/overview/AppCard.tsx
         ├─ components/overview/StatsGrid.tsx
         ├─ components/overview/CostChart.tsx      # 自绘 SVG 面积图
         ├─ components/overview/ModelDistribution.tsx
         ├─ components/login/ArchDiagram.tsx       # 拱形示意图 SVG
         └─ pages/LoginPage.tsx / OverviewPage.tsx / AppDetailPage.tsx / SettingsPage.tsx
```

## 6. 实施步骤（Proposed Changes）

> 每一步都给出「做什么 / 为什么」，实现时按顺序执行；文件均为新建（目录为空）。

### Step 1 脚手架与构建链
- 新建 `package.json`，依赖：`electron`、`electron-vite`、`electron-builder`、`vite`、`@vitejs/plugin-react`、`typescript`、`react`、`react-dom`、`react-router-dom`、`lucide-react`、`tailwindcss`、`@tailwindcss/vite`、`sharp`（dev）；脚本：
  - `dev`: `electron-vite dev`
  - `build`: `npm run typecheck && electron-vite build`
  - `typecheck`: `tsc --noEmit -p tsconfig.node.json && tsc --noEmit -p tsconfig.web.json`
  - `dist:win`: `npm run build && electron-builder --win`
  - `dist:mac`: `npm run build && electron-builder --mac`
  - `gen:icon`: `node scripts/gen-icon.mjs`
- 新建 `electron.vite.config.ts`（renderer 段加 `@vitejs/plugin-react` 与 `@tailwindcss/vite`）。
- 三份 tsconfig：node 侧与 web 侧分开，`strict: true`，路径别名 `@renderer`。
- 为什么：先把「能跑、能类型检查、能打包」的地基立好，后面所有 UI 都在这条链上验证。

### Step 2 设计令牌与全局样式
- `src/renderer/src/styles/index.css`：
  - `@import "tailwindcss";` + `@theme` 定义令牌（见 §7）。
  - 全局：`html,body,#root{height:100%}`、禁用原生滚动条视觉（细滚动条）、`user-select:none`（输入框可选中）、字体栈、`-webkit-font-smoothing:antialiased`。
  - 工具类：`.drag{-webkit-app-region:drag}` / `.no-drag{-webkit-app-region:no-drag}`。
- `styles/tokens.ts` 导出同一批颜色（SVG 图表、logo 需要内联色值）。
- 为什么：一期核心是像素一致，令牌集中才能保证登录页/概览页/占位页风格统一。

### Step 3 无边框窗口 + 自绘标题栏
- `src/main/index.ts`：
  - `BrowserWindow`：`width:1200, height:820, minWidth:1040, minHeight:700`，`frame:false`，`titleBarStyle:'hiddenInset'`（mac），`backgroundColor:'#F6F3EE'`，`contextIsolation:true`、`nodeIntegration:false`。
  - `ipcMain.on('win:minimize'|'win:maximize'|'win:close')`；最大化状态变化时 `webContents.send('win:maximized', bool)`。
  - 启动/关闭/IPC 打印带前缀日志：`[main]`、`[ipc]`。
- `src/preload/index.ts`：`contextBridge.exposeInMainWorld('cpilot', { platform, win: { minimize, maximize, close, onMaximizedChange } })`。
- `components/layout/TitleBar.tsx`：高 40px，左侧 logo + `CPilot | Claude + GPT`（`|` 后文字灰色），右侧最小化/最大化/关闭三个 12px 线性图标按钮（hover 浅色底）；`drag` 区域铺满，按钮 `no-drag`。
  - Windows：按钮在右侧；macOS（`platform === 'darwin'`）：隐藏自绘按钮，改用系统红绿灯（`trafficLightPosition` 已配置），标题左移避让。
- 为什么：参考是无边框窗口；没有窗口控制按钮会直接影响可安装/可用的验收。

### Step 4 侧边栏外壳
- `Sidebar.tsx`：宽 248px，米色底，右侧 1px 分隔线；结构：顶部品牌区（橙色方块 logo + `CPilot | Claude + GPT`，与标题栏不重复：标题栏是窗口级，侧边栏只放 logo+产品名，避免双写）→ 导航组 → 底部邮箱。
  - 导航项：`概览 / Claude / ChatGPT / Claude Code / 设置`，左图标（`LayoutDashboard`、`Sparkles`、`MessageCircle`、`SquareTerminal`、`Settings`）。
  - 激活态：白底胶囊 + 细阴影 + 深色文字；未激活：灰字，hover 加浅底。
  - 应用项右侧：青绿小圆点（`#2E9E7E`）。
  - 底部：`kun.li@calfansai.com`（12px 灰）。
- `PageShell.tsx`：`TitleBar` + 左侧 `Sidebar` + 右侧可滚动内容区（`padding: 32px 40px`）。
- 为什么：登录页不用这套外壳（全屏居中），概览/设置/详情页统一复用它。

### Step 5 通用组件
- `Button`：`variant: primary(黑底白字) | outline(白底描边) | ghost`，尺寸 `sm/md`，`rounded-full`，支持 `icon`。
- `Input`：36–40px 高、白底、`#E6E0D6` 描边、聚焦橙色 1px 描边 + 2px 柔光环；支持 `type=password` + 眼睛切换。
- `Segmented`：轨道 `#EFEAE1`、选中项白底 + 细阴影、圆角胶囊。
- `Card`：白底、`rounded-[18px]`、1px `#EAE4DA` 描边、极轻阴影、`p-5`。
- `Toast`：深色（`#17140F`）胶囊、白字 13px、左侧勾选图标、`fixed top-6 left-1/2`，入场淡入+上移，暴露 `show(message)` 与 4s 自动消失。
- 为什么：这些元素在两页里重复出现（按钮 6+ 次、输入 2 次、分段控件 1 次），组件化后二期接逻辑不用重写样式。

### Step 6 登录页（`/login`）
- 布局：整页米色底 + `TitleBar`（无侧边栏），主体 `flex`：左 hero `flex-1`，右卡片 `w-[452px]`，垂直居中，间距 72px。
- `ArchDiagram.tsx`：SVG（约 520×320）。五段环形弧：`Claude`、`ChatGPT`、`Cowork` 实心黑段（白字），`密钥`（顶部，虚线段 + 浅底）、`Claude Code`（右侧，细虚线轮廓）；所有段底部落在一条 1px 基线上。用 `path` 的 `A` 弧命令按角度切片，`stroke-linecap: butt`，段间 2° 缝隙。
- hero 文案：eyebrow `CLAUDE · CHATGPT · CLAUDE CODE`（12px，`letter-spacing:.18em`，灰）；标题三行 52px/1.06 `font-weight:900`，`letter-spacing:-0.02em`；正文 14px `#7A7368`，行高 1.9，最大宽 400px。
- 登录卡：`Card` 变体（`p-8`、`rounded-[20px]`、更明显阴影）。标题「登录 claude-gpt 账号」20px/700；副标题 12.5px 灰；两个 `Input`（邮箱默认值 `kun.li@calfansai.com`；密码为空、聚焦态截图里即为橙描边）；主按钮「登录」整宽、40px；下方两条居中链接（12px，`#5F594F`，hover 变黑）。
- 交互（静态范围内）：点「登录」→ `navigate('/overview')`；点「使用 API 密钥登录」/「前往平台官网」→ 仅 console 打印（一期不调 `shell.openExternal`，避免占位链接误跳；接口/官网域确定后改真实跳转）。
- 点击「退出登录」（设置页）回到 `/login` 并显示 Toast 文案（与截图一致）。
- 为什么：两页里登录页是「首屏」，文案/信息层级是复刻重点；拱形图是视觉锚点，必须自绘。

### Step 7 概览页（`/overview`）
- 结构（自上而下，`PageShell` 内）：
  1. 标题 `概览`（30px/800，`letter-spacing:-0.01em`），下留 20px。
  2. 应用卡行：`grid grid-cols-2 gap-5`，每张 `AppCard`：56px 圆角图标（Claude 用橙色放射图形占位、ChatGPT 用深色花瓣图形占位、Claude Code 用终端图形）、名称 17px/650、状态行（青绿点 + `已就绪 · 26.1007.2`，12.5px 灰、`truncate`）、右侧 `管理`（outline，sm）与 `打开`（primary，sm，`ArrowUpRight` 图标）。
  3. 余额区：`李坤 · CLAUDE-GPT`（12px，`letter-spacing:.08em`，`uppercase` 灰）→ `$3,826.12`（46px/750，`tabular-nums`，负号/小数点视觉对齐）；`flex justify-between items-end` 结构让 `Segmented`（此电脑 / 整个账号）落在右侧同一行；下一行右对齐「更新于 16:12」+ `RefreshCw` 12px 图标。
  4. `StatsGrid`：一张 `Card`，`grid-cols-4`，列间 `border-l` 1px `#EFE9DF`；每列：标签 13px 灰 → 数值 26px/700（`$` 前缀小号）→ 说明 12px 灰（最多两行）。
  5. 脚注：12px `#9A9287`，与上图间距 20px。
  6. 底部两栏：`grid grid-cols-[2fr_1fr] gap-5`。
     - `CostChart`：卡头「近 30 天费用」+ 右侧「合计 $1,173.88」；SVG `viewBox` 自适应宽、高 220；两条水平网格线（`$1000` / `$500` 左侧 11px 灰标）；橙色 1.5px 折线 + 向下渐变填充（`#C25A31` 18% → 0%）；末端尖峰按照截图形态构造 mock 序列。
     - `ModelDistribution`：卡头「模型费用分布」+「近 30 天」；三行：名称 13px + 右侧金额 12.5px（`tabular-nums`），下方 6px 高圆角条，宽度按金额占比，颜色依次 `#C25A31` / `#3D7A6B` / `#2B2721`，未达 100% 的轨道底色 `#F1ECE3`。
- 交互（静态）：`此电脑 / 整个账号` 切换时切换两套 mock 数字（概览数字/图表两套数据，验证分段控件可用）；点击刷新图标仅更新「更新于 HH:mm」；`管理` 打开应用详情占位页，`打开` 打印日志。
- 布局尺寸按 1200×820 设计，1024×680 最小尺寸下不横向溢出（侧边栏固定、内容区 `min-w-0`，图表 SVG 用 `w-full`）。

### Step 8 其余路由
- `AppDetailPage`（`/apps/:id`）：标题为应用名 + `Card` 占位（「该应用的安装与配置将在下一期提供」+ 返回按钮），保持视觉一致。
- `SettingsPage`（`/settings`）：标题「设置」+ `Card` 内三行：账号（邮箱）、版本（`0.1.0`）、`退出登录`（outline 按钮 → `/login` + Toast）。
- `App.tsx`：`/login` 默认重定向（一期不做登录态，启动落在登录页）；路由表如上；未知路径回 `/login`。
- 为什么：侧边栏可点但不能是死链；用一致的占位页而不是空白，验收时不会误判为缺失。

### Step 9 mock 数据层（为二期留接缝）
- `types.ts`：`Account { name; email; plan }`、`AppInfo { id; name; version; ready }`、`UsageSnapshot { balance; todayCost; todayRequests; monthCost; monthRequests; monthDays; todayTokens; totalCost; totalTokens; totalRequests; updatedAt }`、`ModelCost { name; amount }`、`CostPoint { day; amount }`。
- `data/mock.ts`：导出 `getMockOverview(scope: 'device' | 'account')` 的同步函数，内部两套常量（数值见截图）；图表 31 个点，末端尖峰。所有页面**只**从 `data/mock.ts` 取数，不内联散落数字。
- 为什么：二期后端就绪时，仅把 `mock.ts` 替换为 API client（同签名 Promise 化），页面无需改动。

### Step 10 打包与图标
- `electron-builder.yml`：`appId: com.cpilot.desktop`、`productName: CPilot`、`directories.output: release`、`files: [out/**]`、`win.target: nsis`（`x64`，可选 `arm64`）、`nsis.oneClick:false` + 允许改安装目录、`mac.target: [{target: dmg, arch: [x64, arm64]}]`、`mac.category: public.app-category.developer-tools`。
- `scripts/gen-icon.mjs`：用 `sharp` 把内联 SVG（橙色圆角方块 + 白色 C 形/航向图形）渲染为 `build/icon.png`（1024×1024）；electron-builder 自动用它生成 `.ico` / `.icns`。
- `package.json` 增加 `build.icon: build/icon.png`。
- 说明：mac 安装包必须在 macOS 上执行 `npm run dist:mac`（或无签名 CI）；Windows 上只产 Win 包。

### Step 11 文档
- 新建 `docs/01-static-ui-replica.md`，包含：需求范围、技术选型、设计令牌表、页面与组件映射、mock 数据结构、打包命令，以及**「测试方案与观察指标」**（按你的文档规范）：测试场景（启动/登录跳转/侧栏切换/分段切换/窗口控制/最小尺寸/打包安装）、预期指标（页面在 1024×680 与 1200×820 无溢出、控制台无报错、类型检查 0 error）、日志关键字（`[main]`、`[ipc]`、`[renderer]`）、回归检查清单（无横向滚动条、无字体闪烁、无重复品牌文案）。
- 为什么：与你的长期规范一致，后续二期改动有基线可对比。

## 7. 设计规范（令牌，实施时直接采用）

| 类别 | 值 |
| --- | --- |
| 背景（窗口/侧栏） | `#F5F2EC` |
| 卡片 | `#FFFFFF`，描边 `#EAE4DA`，圆角 18px，阴影 `0 1px 2px rgba(20,18,15,.04), 0 8px 24px -18px rgba(20,18,15,.18)` |
| 主文字 | `#14120F`；次文字 `#7A7368`；弱文字 `#A39B8F` |
| 强调橙 | `#C25A31`（聚焦描边、图表、条形） |
| 青绿 | `#2E9E7E`（在线点）/ `#3D7A6B`（条形） |
| 分段轨道 | `#EFEAE1`；输入描边 `#E6E0D6` |
| 主按钮 | 底 `#14120F`、字 `#FFF`、圆角 999、高 36(sm)/40(md) |
| 字号 | 11/12/12.5/13/14/17/20/26/30/46/52 |
| 字族 | `-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", Inter, sans-serif` |
| 窗口 | 默认 1200×820，最小 1040×700，标题栏 40px |
| 布局 | 侧栏 248px，内容内边距 32px 40px，卡片间距 20px |

## 8. 假设与决策（Assumptions & Decisions）

1. **名称 CPilot 为暂定**，集中定义在 `src/renderer/src/brand.ts`（产品名、副标题、平台域名、版权），后续改名只动一处。
2. **一期不做登录态**：启动固定落在 `/login`，点「登录」仅路由跳转，不存 token、不校验。
3. **不接后台**：所有数值来自 `data/mock.ts`；真实接口就绪后新增 `api/client.ts`，页面改为异步取数（本期不预埋 fetch 代码，避免无用抽象）。
4. **不下载/安装本机应用、不写任何系统配置**；「打开/管理」仅路由或日志。
5. **图表自绘 SVG**，不引入 ECharts/Recharts。
6. **官网跳转一期仅打印日志**，等平台域名确定后改 `shell.openExternal`。
7. **mac 包需 macOS 构建**；一期不配置代码签名/公证（首次打开会有 Gatekeeper 提示，文档中说明）。
8. **无自动化测试**：一期验收 = 类型检查 + 手工 UI 对照清单（避免为纯静态 UI 引入 Vitest 的过度工程）。
9. **仅中文文案**，与截图一致；不做 i18n。
10. **Tailwind v4 + CSS 变量**：若 `@tailwindcss/vite` 与当前 electron-vite 版本冲突（安装时验证），退化为纯 CSS + 变量文件，不改变页面结构。

## 9. 验收与验证（Verification）

1. `npm install` 成功；`npm run gen:icon` 产出 `build/icon.png`。
2. `npm run typecheck` **0 error**。
3. `npm run dev` 启动后：
   - 登录页与截图逐项对照（Toast 文案、拱形图分段、标题换行、输入框聚焦橙色描边、链接位置）。
   - 点「登录」→ 概览页；侧栏 active 态正确；三个应用项有青绿点。
   - 概览页逐项对照（两张应用卡、四宫格分隔线、余额 46px、分段控件切换两套数字、图表 $1000/$500 网格、模型条形颜色/宽度）。
   - 窗口控制：最小化/最大化/还原/关闭均生效；最大化后按钮图标切换。
   - 1200×820 与缩到 1040×700 均无横向滚动条、无文字截断异常（应用状态行允许省略号）。
   - 所有路由可达：`/login`、`/overview`、`/apps/claude`、`/settings`。
   - 控制台无 error；日志关键字 `[main]`、`[ipc]` 可按预期出现。
4. `npm run dist:win` 产出 `release/*.exe`（NSIS），安装后应用可启动、标题栏与主界面正常。
5. `npm run dist:mac` 在 macOS 上产出 dmg（Windows 环境跳过，标注为待验证）。
6. 文档 `docs/01-static-ui-replica.md` 完成，含「测试方案与观察指标」章节。

## 10. 风险与规避

| 风险 | 规避 |
| --- | --- |
| 新版本 Electron / Tailwind v4 与 electron-vite 兼容问题 | 安装后立即跑 `dev` + `typecheck` 冒烟；Tailwind 冲突则退化纯 CSS（决策 10） |
| 无边框窗口在 Win 上拖拽/双击最大化异常 | 拖拽区用统一 `.drag` 类，按钮加 `.no-drag`；双击标题栏交给系统行为验证 |
| 1024×680 下内容溢出 | 侧栏固定宽 + 内容区 `min-w-0` + SVG `w-full`；验收明确检查 |
| mac 打包无法在本机验证 | 一期只保证配置正确，标注需 macOS 构建；文档写清命令 |
| 依赖下载慢/失败 | 已使用 npmmirror 源，必要时 `npm i --prefer-offline` |

## 11. 二期（不在本次实施）

真实接口对接（登录、余额、用量、模型分布）、登录态持久化（safeStorage）、平台官网跳转、专用密钥创建、Claude/ChatGPT/Claude Code 本机安装与配置、自动更新。