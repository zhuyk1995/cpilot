# CPilot 小白化改造：问题梳理（2026-11-30）

> 来源：用户 2026-11-30 反馈 + 9 张实测截图。定位结论：**当前版本是「开发者工具」，目标产品是「小白一键配置器」**。
> 本文只做归类与排期，不改代码。

## 0. 一句话结论

现在的心智模型是「把配置文件写对」，目标心智模型是「点两下就能用」。所有 P0 问题都源于这一点：
界面把「怎么配」暴露给了用户，而用户只关心「装好没有、能不能用」。

## 1. 问题清单

### A. 信息架构与流程（P0）

| # | 问题 | 证据 | 根因 | 改法 |
| --- | --- | --- | --- | --- |
| A1 | 没有初始化向导：登录后仍是空壳，用户要逐页自己配 | 全流程 | 缺「环境检测 → 勾选 → 一键安装/接入」引导 | 首启向导，默认全选，一键完成 |
| A2 | 应用页暴露「专用密钥与接入配置」（网关/密钥/配置文件） | 图4 | 接入是开发者视角 | 改为「已自动配置 · 模型 X」，明细收进「高级」折叠 |
| A3 | 「去配置」+「未找到 provider 配置（先打开一次 Claude 会生成）」 | 图4、图8 | 把内部实现细节当用户提示 | 自动初始化；失败静默重试，只在真正失败时给一句人话 |
| A4 | 「商店包 / 本机安装」术语 | 图9 | 安装来源不该出现在 UI | 统一显示「已安装 · 版本」 |
| A5 | 每页底部「返回概览」 | 图5、图6 | 侧边栏已可导航 | 删除 |
| A6 | 「探测提示：…」技术文案 | 图8 | 调试信息外泄 | 删除，仅写日志 |

### B. 网络依赖与安装（P0）

| # | 问题 | 证据 | 根因 | 改法 |
| --- | --- | --- | --- | --- |
| B1 | 到处「打开官网 / 打开下载页」 | 图5、图6 | 无安装包直链，降级成开网页 | 平台侧托管安装包，客户端内下载+安装 |
| B2 | 用户无 VPN 打不开官网 | 反馈原文 | 依赖公网可达 | 全部走平台域名/CDN |
| B3 | 汉化包没有自动检测/安装 | 反馈原文 | 功能缺失 | 检测应用语言 → 自动装中文包（或快捷方式方案） |

### C. 品牌与资源（P0）

| # | 问题 | 证据 | 改法 |
| --- | --- | --- | --- |
| C1 | 仍显示 `claude-gpt` / `callfansai.com` | 图7 登录页、图3「已接入 claude-gpt」 | 全量替换为 **Onekit**（`BRAND` 单点改，含登录页、接入徽标、关于） |
| C2 | 官网打不开、API 密钥登录不可用 | 图7 | 换可达域名；API 登录要么实现要么删掉入口 |
| C3 | 登录页配图被压扁 | 图7 | ArchDiagram 固定 viewBox 被容器压缩，改等比缩放 |
| C4 | 「One cloud」命名 | 反馈原文 | 统一为 Onekit |

### D. 视觉细节（P1，需逐项对参考产品校对）

| # | 问题 | 证据 | 现状代码 | 改法 |
| --- | --- | --- | --- | --- |
| D1 | 侧边栏应用名被截断（`Cha...`、`Claude C...`） | 图1 | 项宽 180px，名称+版本(11px)+状态点挤一行 | 名称占满、版本移到二级行或 hover，或加宽侧边栏 |
| D2 | 按钮大小不统一（「管理」小、「打开」大） | 图2 | 两者同为 `size="sm"`，差异来自实心+图标 | 统一高度与内边距，图标不撑高 |
| D3 | 模型 logo 不对 | 图1/2 | Claude 手绘放射线、DeepSeek 用 “DS” 文字块 | 换正式品牌图标（单色/彩色两套） |
| D4 | 详情页头部信息拥挤、字号层级乱 | 图1/3 | 30px 标题 + 12px meta + 角标混排 | 按参考产品：标题 24–26、meta 12、角标统一 |
| D5 | 全站按钮/间距/圆角/字号需再校 | 多图 | 四档字号已统一，但按钮高度仍不齐 | 建立 Button 尺寸档位表，禁止局部覆盖 |

### E. 功能缺口（P1/P2）

| # | 问题 | 说明 |
| --- | --- | --- |
| E1 | DeepSeek 被当成「第三方本地安装工具」 | 现在识别 Chrome PWA + 本机档案；应只走官方入口，删掉自造档案 |
| E2 | AIGC 创作台并入 | 新增入口与页面（形态待定） |
| E3 | LOOP 并入 | 同上 |
| E4 | 高级模式 | 是否保留「手动配置」入口给技术用户（建议收进设置-高级） |

## 2. 目标形态：一次点击的初始化流

```
启动 → 环境检测（勾选要装的应用，默认全选）
     → 一键安装 + 自动接入（进度条，可暂停）
     → 登录 Onekit（可跳过，登录后自动补齐密钥）
     → 完成页：「打开 Claude / ChatGPT / Claude Code / DeepSeek」
```

应用页只保留四件事：**状态、打开、更新、卸载**；其余全部折叠到「高级」。

## 3. 排期建议

| 批次 | 内容 | 目的一周内可见 |
| --- | --- | --- |
| P0-1 文案与噪音清理 | 删「专用密钥」块、返回概览、探测提示、商店包；品牌全量换 Onekit；登录页配图修复 | 立刻减少困惑 |
| P0-2 首启向导 | 环境检测 → 勾选 → 一键安装/接入 → 登录 → 完成 | 小白可独立完成 |
| P0-3 安装与汉化 | 平台托管安装包 + 内嵌下载 + 汉化包自动安装 | 摆脱官网依赖 |
| P1 视觉校对 | 侧边栏截断、按钮尺寸、logo 资产、详情页层级 | 接近参考产品 |
| P2 功能并入 | DeepSeek 官方化、AIGC 创作台、LOOP | 功能对齐 |

## 4. 需要产品侧确认

1. 安装包由谁托管、地址是什么（决定能否内嵌下载）。
2. 汉化包方案：快捷方式改语言，还是替换应用内资源。
3. AIGC 创作台 / LOOP 是内嵌页面还是外链。
4. Onekit 的正式域名（登录、官网、API 三处）。
5. 是否保留「高级/手动配置」入口。

## 5. 2026-11-30 第一批已落地

- 品牌：`claude-gpt` / `callfansai.com` 全量替换为 **Onekit**（登录页、接入徽标、关于、窗口标题）。
- 登录页：删除「使用 API 密钥登录」「前往平台官网」死链；文案改为「登录后自动检测/安装/配置」；架构图等比缩放。
- 应用详情：删除「专用密钥与接入配置」整块 → 单行「应用配置（已自动配置 · 模型 X / 自动配置）」；删「商店包/本机安装」→「已安装」；删底部「返回概览」「探测提示」；无直链不再引导开官网（改为「准备中」并禁用）。
- 设置：帮助只保留「打开日志文件夹」；关于去掉官网按钮；卸载与密钥文案去术语；密钥区注明「安装时已自动配置，一般不用改」。
- 侧边栏：改为两行（名称 + 版本小字），修复应用名被截断。
- 按钮：概览「管理/打开/安装」统一 `min-w-[76px]`。
- 图标：Claude 八角星芒、ChatGPT 六向结、DeepSeek 鲸鱼剪影，替换原来的手绘近似。
- DeepSeek：改为「只走官方网页版」，不做本地安装/接入/卸载，概览显示「网页版」。
- 自动配置：登录进入概览后，若检测到已安装但未配置的应用，自动写入默认配置（每会话一次），结果以提示条展示。

## 6. 仍需信息才能做

1. 安装包直链/平台分发地址（当前「准备中」占位）。
2. 汉化包方案（快捷方式 or 内嵌资源）。
3. AIGC 创作台 / LOOP 的形态。
4. Onekit 正式域名（现为 `onekit.app` 占位）。
5. 首启向导是否要做（依赖 1 与登录后自动签发密钥）。

### 6.1 必须优先解决：初始化配置目前是空的（不是代码 bug）

一键自动配置的**代码链路是通的**（`gateway.get()` → `applyToInstalledAgents()` → `writeAccess()` →
备份 + 原子写 + 回读校验），但全新安装的机器上跑不出结果，缺的是平台侧两项输入：

| 缺口 | 现状 | 需要的输入 |
| --- | --- | --- |
| 服务地址 | `defaultGateway()` 默认 `baseUrl: ''`，只有 `CPILOT_GATEWAY_URL` 环境变量能填 | Onekit 正式网关地址（打包时注入或登录后下发） |
| 密钥 | 登录只拿 accessToken / idToken，**不会签发 skey**，vault 为空；`writeAccess` 缺 token 会拒绝写入 | 登录后自动签发密钥并写入 vault 的接口 |

因此「登录后自动完成配置」目前只是界面承诺，实测会静默跳过（已改成不弹技术报错，见 §7）。
登录页副标题与首启向导都不应在拿到这两项输入前对外承诺「配置已完成」。

## 7. 2026-11-30 自检复核（第二轮）

对第一批改动逐条回查，发现并修掉以下「看着改了其实没改干净」/真实缺陷：

| # | 问题 | 修复 |
| --- | --- | --- |
| 1 | 概览「安装」按钮仍直接调 `local:install`，无直链时主进程会 **打开官网下载页**（B1 漏网） | 概览只做状态展示，安装统一进详情页；主进程无直链时返回「安装包正在准备中」，**不再打开任何网页** |
| 2 | DeepSeek 的自造「本地接入档案」仍在 `access.ts`（`apps/deepseek.json`），E1 只改了 UI | 彻底删除读写档案、`defaultBaseUrl/defaultModel`、清单里的本机探测；只保留官方网页版打开 |
| 3 | DeepSeek 详情页显示「未接入」：`access.configured=false` 覆盖了 `state.connected=true` | 官方网页版恒视为已接入 |
| 4 | 未安装时安装状态行徽标仍写死「已安装」 | 按 `isWeb / installed` 正确显示 |
| 5 | 退出登录 toast 仍写「本地专用密钥已删除…请到官网操作」 | 改为「本机保存的登录信息已清除」 |
| 6 | 更新检查提示「可在 apps.json 里补 latestVersion」、详情页「在上方管理里更新」（方向反了） | 改成人话，方向纠正 |
| 7 | 错误提示外泄技术细节：HTTP 401/402/429、`/v1/models`、`sha256`、退出码、`回读校验失败：xx`、登录令牌、错误码 | 全部改成人话；概览错误态改为固定文案 |
| 8 | 浏览器预览态仍显示 `CLAUDE-GPT` 与 `kun.li@calfansai.com` | 换成 Onekit 演示账号；概览副标题不再显示套餐名 |
| 9 | 卸载确认弹窗列出一长串配置文件绝对路径 | 只列应用名，路径不展示 |
| 10 | 详情页「安装状态」把 `binaryPath` 整条路径摊给小白 | 改为「已安装在本机，点右上角打开即可使用」 |
| 11 | 设置页输入框出现 `your-gateway.example.com`、`sk-...`、`密钥（skey）` | 改成平台下发说明；标签去术语 |
| 12 | 自动配置缺少初始化参数时，概览会弹「还没有可用的网关地址」 | 静默跳过，只在真正配置成功/失败时给一句人话 |

复核结果：`npm run build` 通过，`npm test` 150/150 通过（2026-11-30）。

> 关于旧词残留：`docs/02`、`06`、`08`、`09`、`10` 是改造前的调研/设计记录，
> 文中 `claude-gpt`、`callfansai.com`、`CLAUDE-GPT` 是对当时界面与后端配置的引用，保留作历史快照；
> **运行时代码与所有用户可见界面已全量替换为 Onekit**。
> 主进程 `API_BASE` / `SSO_ISSUER` 仍是 `callfansai.com`，因为那是真实可登录的后端地址，
> 正式域名确定前改了会直接断登录，属于 §6 待决策项 4。

## 8. 已知未修复项（2026-11-30 出包前复核）

按「能不能靠改代码解决」分三类，**这一版安装包全部保留现状**：

### A. 需要平台侧输入，代码单方面修不了

| # | 缺口 | 影响 | 需要的输入 |
| --- | --- | --- | --- |
| A1 | ~~`defaultGateway()` 默认 `baseUrl: ''`~~ **已在 §16 解决**：默认 `https://api.callfansai.com` | ~~全新安装后自动配置拿不到服务地址~~ | — |
| A2 | ~~登录只拿 token，不签发 skey~~ **已在 §16 解决**：登录后自动 `reveal` 并写入 vault | ~~`writeAccess` 缺密钥会拒绝写入~~ | — |
| A3 | `build/apps.json` 四个应用都没有 `downloadUrl` | 所有安装/更新按钮显示「准备中」，装不了 | 安装包直链与分发地址 |
| A4 | 登录页仍写「登录后自动完成检测、安装与配置」 | 与 A1~A3 组合起来是**界面承诺 > 实际能力** | A1~A3 落地后自然兑现；落地前不应写死承诺 |
| A5 | ~~更新源指向 `http://47.87.66.98:3000/...`（境外明文 HTTP，实测 ~6.5 KB/s）~~ **已解决（§13）**：切到 `https://share.callfansai.com/cpilot/`，实测 ~5 MB/s | 下载 118MB 要数小时 | 已由用户提供国内源地址；`API_BASE`/`SSO_ISSUER` 仍指向 `callfansai.com`（登录用，改了会断登录，未动） |

### B. 功能路径不完整（能修，但要改安装器，本版未动）

| # | 缺口 | 说明 |
| --- | --- | --- |
| B1 | **从 Windows「应用和功能」直接卸载，不会还原 agent 配置** | 还原逻辑目前只挂在应用内「设置 → 卸载 CPilot」按钮上；NSIS 卸载器没有调用它。需在 `build/installer.nsh` 加 `customUnInstall` 钩子，卸载前执行 `CPilot.exe --cpilot-cleanup`（主进程新增无窗口的还原分支）。改动涉及安装器，需真机验证卸载流程，本版未引入 |
| B2 | 汉化包自动检测/安装 | 方案未定（快捷方式改语言 or 替换应用内资源） |
| B3 | 首启向导（检测 → 勾选 → 一键安装 → 登录 → 完成） | 依赖 A1~A3 |
| B4 | AIGC 创作台 / LOOP 入口 | 形态未定（内嵌页面 or 外链），侧边栏暂未加入口 |
| B5 | 设置页「模型与密钥」是否收进「高级」折叠 | A2 要求「明细收进高级」，但「应用生效」「获取模型列表」是后续明确要求可见的功能，未擅自折叠 |

### C. 工程/发布限制

| # | 缺口 | 说明 |
| --- | --- | --- |
| C1 | 安装包**未签名** | 需要代码签名证书；Windows SmartScreen 会拦，首次运行需「更多信息 → 仍要运行」 |
| C2 | 版本号仍是 dev 快照 `0.1.0-dev.202611260937.b75d920` | 正式发版需改 `package.json` 并打 tag（见 `docs/04-ci-release.md` §5） |
| C3 | 未在真机 GUI 逐项验证 | PWA AUMID 启动、ChatGPT `env_key` 是否真的生效、卸载器命名与弹窗文案、NSIS 卸载流程 |
| C4 | 安装包体积 119MB | `electron-builder.pkg.yml` 去掉了 `electronLanguages` 以绕开沙箱删除限制，带全部 locale |

## 9. 2026-11-30 第四轮：DeepSeek 改为官网直连，摘除中间下载器

用户指定官方入口 `https://www.deepseek.com/harness/`（DeepSeek Harness 官方预览页），
要求「使用官网连接，不要使用中间下载器」。核查后发现 DeepSeek 虽已标 `officialOnly`，
但仍残留在 CPilot 自己的安装包分发链路里：`build/apps.json` 有 deepseek 条目、
详情页仍显示「检查更新」、`targets.ts` 还留着本地 exe 探测路径与官网首页回退。

本轮把代码、清单、界面三处一起收口：

| 层 | 改动 |
| --- | --- |
| 官方地址 | `targets.ts` 新增 `DEEPSEEK_OFFICIAL_URL = 'https://www.deepseek.com/harness/'`，换地址只改这一处；`LocalAppState.webUrl` 由 detect 带到界面，界面不硬编码 |
| 启动 | `launch.ts` 的 web 分支只用 `webUrl`，删掉 `downloadPageUrl` 回退；点「打开」直接连官网，不经过任何清单或下载器 |
| 安装包清单 | `manifest.ts` 的 `defaultEntries()` 过滤 `officialOnly`；`installerInfo()` 对官网应用直接返回 undefined；外部清单硬塞的 deepseek 下载项也不会被合并采纳；`build/apps.json` 删掉 deepseek 条目（只剩 3 个需要本机安装的应用） |
| 下载 / 卸载 | `apps.ts` 的 `installApp` / `uninstallApp` 对 `officialOnly` 直接拒绝，从主进程层面杜绝中间下载器 |
| 本机探测 | `targets.ts` 清空 DeepSeek 的 `executables` / `binaries`；`inspect.ts` 的 PowerShell 查询早已不含 DeepSeek |
| 接入配置 | `access.ts` 保持「官网直连不写本机配置、不落任何档案」 |
| 界面 | 概览卡片「网页版」→「官网直连」；详情页顶部按钮「打开官网」、隐藏「检查更新」、不再拉安装包清单；徽标改「官网 / 官网直连 / 使用状态」；管理区给「打开官网」动作并补齐「停用」；侧边栏绿点提示「官网可用」 |
| 回归测试 | `manifest.test.ts` 改为断言官网应用不进清单、外部清单注入的下载项无效、内置清单只剩 3 项 |

验证：`npm run typecheck` 通过、`npm test` 150/150 通过、`npm run build` 通过（渲染包 785.29 kB）。
本轮随附新安装包 `release-pkg10`。

> 仍待确认：`/harness/` 是用户指定的官方入口；若实际希望打开对话页 `chat.deepseek.com`，
> 只需改 `DEEPSEEK_OFFICIAL_URL` 一处，界面与安装包清单都不用动。

## 10. 2026-11-30 第五轮：概览排版按参考图复刻

用户贴出参考产品（AI Pilot / Claude-GPT）与 CPilot 的并排截图，指出排版差距大。
放大逐项比对后确认，主要不是「风格不同」，而是几处实打实的布局问题：

| # | 差距 | 修复 |
| --- | --- | --- |
| 1 | 应用卡片用 `grid-cols-2`，3 张卡排成 2+1、右侧空一大块；参考是 3 张一行铺满 | 改 `grid-cols-3 gap-3`，三张卡一行铺满 |
| 2 | 卡片是「logo + 名称 + 按钮」全挤在一行；参考是「logo+名称/状态在上、两个按钮在下一行」 | `AppCard` 改上下两段，按钮在下一行并撑满卡片宽度 |
| 3 | logo 54px、名称 16px、卡片内边距 20px；参考明显更小 | logo 44px、名称 14px、状态 11px、内边距 16px、按钮 h-8 / 12px |
| 4 | 侧边栏 240px、行高与字号偏散；参考窄且紧凑 | 宽度 200px、行高 `min-h-9`、内边距与菜单间距收紧；**版本号两行保留**（用户此前明确要求侧边栏显示版本） |
| 5 | 标题 26px、余额 44px、统计数值 26px、区块间距 `mt-9` / `gap-5` | 标题 22px、余额 36px、统计数值 20px、区块间距统一收到 `mt-4~mt-6` / `gap-3~gap-4` |
| 6 | 统计卡 / 图表卡内边距 20px、图表高 200px | 内边距 16px、图表高 150px、说明文字 11px |
| 7 | 加载骨架与新间距不一致 | 同步收紧，避免数据回来时整页跳动 |

**保留未改**（用户此前拍板，或属于功能差异）：
- 概览 1040px 居中版心；
- 侧边栏两行显示版本号；
- 参考概览是 Claude / ChatGPT / Claude Code 三张，CPilot 是 ChatGPT / Claude Code / DeepSeek（Claude 走侧边栏、DeepSeek 是后加的第四个应用）——**布局形态已一致，卡片内容未强行替换**；
- 参考余额右侧是「此电脑 / 整个账号」，CPilot 是应用筛选（后加功能），位置相同。

**视觉验证**：用无头 Chrome 打开渲染产物预览（`HashRouter #/overview`，无主进程桥接走 mock 数据）截图核对：
三张卡一行铺满、右侧无空白、上下两段结构、无文字截断或按钮变形。
预览态因缺少主进程桥接，卡片显示「状态未知 / 安装」，真实安装包会显示「已就绪 · 版本 / 打开」。

验证：typecheck、build、150/150 测试通过；随附新安装包 `release-pkg11`。

## 11. 2026-11-30 第六轮：DeepSeek 回归「本机桌面应用」，纠正第五轮的方向偏差

用户贴出 DeepSeek 详情页截图，明确指出：**「这里的 deepseek 是检测的下载安装 deepseek 本地应用 非网页」**。
第四轮把「只走官网、不要中间下载器」理解成「做成纯网页直连」，方向错了——用户要的一直是
**跟另外三个应用一样的本机桌面应用**：检测安装状态、版本、下载安装、打开、更新、卸载。

### 事实核查（决定实现边界）

| 来源 | 结论 |
| --- | --- |
| 官网 `www.deepseek.com/harness/` | DeepSeek Harness 原文：「我既可以是桌面应用，也可以通过代码启动为网页」——**确实是本地桌面应用** |
| 同页「开发者体验」 | 只提供 `npx @deepseek-ai/dsh web` 与 `git clone github.com/deepseek-ai/deepseek-harness`，**没有 Windows exe 安装包直链** |
| 搜索到的「Windows 客户端下载」站 | `deepseekagent.io` 自述 "community-maintained, **not an official DeepSeek product**"；`deepseekharness.online` 走夸克网盘；`deepseekdsh.com` / `deepseekharnessplugins.com` 是第三方教程与插件站——**正是用户说的「中间下载器」** |

因此本轮原则是：**形态回归本地应用，但下载源只认官方，绝不接第三方打包站/网盘镜像**。

### 改动

| 层 | 改动 |
| --- | --- |
| 目标注册 | `targets.ts` 删 `officialOnly` 与 `kind:'web'`；DeepSeek 改 `kind:'desktop'`，补 6 个 Windows 常见安装路径、`appxNames`、`startAppPattern`；新增 `isOfficialDownloadUrl()` 官方域名白名单（`deepseek.com` / `github.com/deepseek-ai`） |
| 本机探测 | `inspect.ts` 的 PowerShell 查询重新纳入 `DeepSeek|DSH`；`detect.ts` 删掉「官网直连」假状态分支，新增 DeepSeek 开始菜单 AUMID 兜底（NSIS 安装不在 AppX 包里），其余走 exe 路径 + 版本元数据 |
| 启动 | `launch.ts` 删掉「打开官网」分支，一律启动本机应用（AppX 走 AUMID、独立安装走 `shell.openPath`） |
| 安装包清单 | `build/apps.json` 补回 deepseek 条目（`pageUrl` = 官网 harness，`downloadUrl` 留空）；`manifest.ts` 四个目标都进清单，但合并外部清单时对 deepseek 的直链做白名单校验，非官方直链直接丢弃 |
| 下载 / 卸载 | `apps.ts` 放开 DeepSeek 的安装与卸载链路，并在 `installApp` 里做**二次官方校验**（防清单缓存被绕过）；无直链时仍返回「安装包正在准备中」，不打开任何外部下载页 |
| 接入配置 | `access.ts` 不代写 DeepSeek 配置、不自造本地档案：读态返回「应用内设置」，写入返回「请在 DeepSeek 应用里完成模型设置」；`applyAll.ts` / `OverviewPage` 继续跳过 DeepSeek 的自动配置 |
| 界面 | 详情页删掉全部「官网可用 / 官网直连 / 无需配置 / 打开官网 / 不经过下载工具 / 使用状态」文案，恢复「安装状态 · 已安装 · 检查更新 · 下载安装 · 卸载 · 恢复配置 · 停用」通用结构；概览卡片与侧边栏删掉「官网直连 / 官网可用」状态；关于页文案改为「检测、安装并管理…桌面应用」，去掉「一次登录即可完成全部配置」的空承诺 |
| 共享类型 | `shared/local.ts` 删 `webUrl` 字段与 `installSource:'web'` |
| 回归测试 | `manifest.test.ts` 从「官网应用不进清单」改为「四个应用都在清单（DeepSeek 是本机应用）+ 拒绝第三方直链 + 接受官方直链 + 白名单单测」 |

### 仍未闭合（本轮无法自己造）

1. **官方 Windows 安装包直链缺失**：官网 harness 页只有 npx / 源码两种安装方式，没有官方 exe。
   `build/apps.json` 的 deepseek 条目因此没有 `downloadUrl`，安装按钮显示「准备中」。
   需要产品侧给出官方直链（+ `sha256`）或把官方包托管到平台分发；**代码侧已留好位置，填进去即可生效**。
   已加白名单拦截，不会有人误把第三方打包站的链接塞进来。
2. 未真机验证：NSIS 安装的开始菜单 AUMID 启动、exe 版本元数据读取、`Get-AppxPackage` 是否能命中 DSH 的商店包形态。
3. 第四轮列的其他缺口仍在：Windows「应用和功能」直接卸载不还原 agent 配置（B1 卸载钩子）、
   默认网关地址为空 / 登录不签发密钥、安装包未签名、dev 快照版本号。

验证：`npm run typecheck` 通过、`npm test` **153/153 通过**、`npm run build` 通过（渲染包 783.90 kB）。
用无头 Chrome 渲染 `#/apps/deepseek` 截图核对：页面已是「未安装 / 安装状态 / 下载安装 / 卸载 / 恢复本机配置」的本地应用结构，
「官网直连 / 打开官网 / 无需配置 / 不经过下载工具」全部消失；包内 `apps.json` 4 项齐全、`app.asar` 已含新官网来源校验逻辑且无旧文案。

随附新安装包 `release-pkg12\CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe`（119 MB，
SHA256 `10de39969273e2ef11a56830c38897b08b46973b68b8bddd3a1c1fd40a0e6662`）与改后预览图 `deepseek-preview-after.png`。

---

## 13. 2026-11-30 第七轮：更新源切到国内 HTTPS（用户指定 `https://share.callfansai.com/cpilot/`）

### 核实到的事实（不是猜的）

| 项 | 旧 | 新 |
| --- | --- | --- |
| 清单地址 | `http://47.87.66.98:3000/release/cpilot/latest.json` | `https://share.callfansai.com/cpilot/latest.json` |
| 协议 | 明文 HTTP（境外 IP） | HTTPS（nginx） |
| 实测 Range 1MB | **~6.5 KB/s**（15 秒只收 97KB，超时） | **~5 MB/s**（0.2 秒收满，206） |
| 目录内容 | — | `latest.json` + `CPilot-Setup-…-x64.exe`，均 200 |

**关键发现：只改一处会白改。**
服务端 `latest.json` 里 `assets[].url` 仍写着 `http://47.87.66.98:3000/...exe`，
且 `size=124342504` / `sha256=cb521560…` 描述的是**老包**；新域名上放的其实是 pkg12
（`124448207` / `10de3996…`，已下载整包校验一致）。此外已装用户的
`resources/update-feed.txt` 仍是旧地址，优先级**高于**代码默认值。

### 落地（四层）

1. **新地址单处定义**：新增 `src/main/update/source.ts` 的 `UPDATE_FEED_URL`。
   `src/main/index.ts` 的 `DEFAULT_UPDATE_FEED` 与 `build/update-feed.txt` 同步切到国内源。
2. **存量用户自动迁移**：`resolveUpdateFeed()` 检测到 `update-feed.txt` 里仍是 47 开头时，
   就地映射到国内源并写一行 `feed migrated:` 日志，装了本版的机器**无需再重装、无需手改**。
   注意 pkg12 及更早的机器代码里没有这段逻辑，需先手改 `update-feed.txt` 一行或安装本版。
   环境变量 `CPILOT_UPDATE_FEED` 是显式意图，不覆盖。
3. **清单下载源归一化**：`alignManifestAssets()` 把 `assets[].url` 里仍指向旧慢源的地址
   改到「清单所在目录 + 同名文件」，119MB 不再绕回 47。跨源后旧清单的 `size`/`sha256`
   描述的是另一个包，一并丢弃，降级为按响应 `Content-Length` 校验长度（HTTPS 保证完整性）；
   服务端清单换成新地址后不再改写，sha256 完整保留。
4. **发版侧源头修正**：`dist/latest.json` 用 pkg12 真实文件重新生成，
   `url` 指向 `https://share.callfansai.com/cpilot/`、`size=124448207`、
   `sha256=10de3996…`；`make-update-manifest.mjs` / `deploy-update.sh` 的示例
   `--base-url` 同步换成国内源；`docs/11-update-hosting.md` 全文重写（旧源降级为历史章节）。

### 验证

- `npm run typecheck` 通过；`feed.test.ts` 14/14（新增 6 条：旧源识别、清单地址迁移、
  asset 归一化、跨源丢弃校验值、端到端旧清单归一化、新清单保留校验值）。
- **真实网络冒烟**：直接拉 `https://share.callfansai.com/cpilot/latest.json`，
  服务端那份仍指向 47 的清单被归一化后 asset.url 落在
  `https://share.callfansai.com/cpilot/CPilot-Setup-…-x64.exe`，`ok=true`。
- `npm test` **159/159 通过**、`npm run build` 通过（渲染包 783.90 kB）。
- 随附新安装包 `release-pkg13\CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe`
  （119 MB，SHA256 `73b263e7e5d09a212ee2a637807d2fbdaef75966a1b896b99ee9ec8fea6bcde1`）。
  已核验包内 `resources/update-feed.txt` 为国内源、`app.asar` 含新默认地址且旧地址仅存在于迁移白名单/注释，
  `out/main/index.js` 里不再有生效的旧默认值。

### 留到最后（不是代码问题）

1. **服务端那份 `latest.json` 需要覆盖**：当前它仍写着旧地址 + 老包摘要。
   客户端兜底已经保证不会再走慢线，但会降级为长度校验（无 sha256）。
   把 `dist/latest.json` 上传到 `https://share.callfansai.com/cpilot/latest.json` 覆盖即可恢复完整校验——
   **需要运维侧上传权限，本轮无法自己完成**。
2. `API_BASE` / `SSO_ISSUER` 仍是 `account.callfansai.com` / `sso.callfansai.com`（登录用，改了会断登录，未动）。
3. 上一轮列的 B1 卸载钩子、A1~A4 平台输入、未签名、dev 快照版本号仍在。

---

## 14. 2026-11-30 第八轮：更正 `latest.json` 打包产出（用户指出「放上去的还是原来的」）

### 先认错：第七轮交付的清单是错的

第七轮随包附的 `dist/latest.json` 是在**出 pkg13 之前**基于 pkg12 生成的。
最终交付的安装包是 pkg13 之后又重新构建的一次，exe 内容变了，但清单没有跟着重生成：

| 对象 | size | sha256 | 说明 |
| --- | --- | --- | --- |
| 服务端 `latest.json` 声明 | 124342504 | `cb521560…` | 11-27 老包，url 仍指向 47 |
| 服务端实际 exe | 124448207 | `10de3996…` | pkg12 |
| 第七轮交付的 `dist/latest.json` | 124448207 | `10de3996…` | 描述 pkg12，**既不是服务端那个包，也不是交付包** |
| 实际交付的 pkg13 exe | **124449325** | **`73b263e7…`** | 用户拿到的包 |

即：清单与服务端文件、与交付包三者互不一致。若运维照第七轮说明把 `dist/latest.json`
传上去，客户端会按错误摘要校验失败（或降级为长度校验）；而且服务端 exe 是 pkg12，
换清单不换 exe 同样对不上。**这不是服务端没更新，是我产出的文件本身就不对。**

### 落地

1. **`latest.json` 成为打包产出**：重写 `scripts/make-update-manifest.mjs`。
   - 默认从 `electron-builder*.yml` 的 `directories.output` 读输出目录，扫描其中的安装程序
     （也支持 `--from-dir` / `--file`），**不再手填 exe 路径**；
   - 产出 `<输出目录>/latest.json`（与 exe 同目录）+ `dist/latest.json`（兼容副本），两份完全一致；
   - 回读自检 `size` / `sha256` / `url`，任一不符直接失败；`version` 与 `package.json` 不一致时告警；
   - `--base-url` 默认国内源，杜绝再生成指向 47 的清单。
2. **接进出包流程**：`package.json` 新增 `release:manifest`（只产清单）与
   `release:win`（build → 打包 → 自动产清单）。以后「清单描述上一版包」这类错误被流程挡住。
3. **用 pkg13 真实值重新生成**：`release-pkg13/latest.json` 与 `dist/latest.json`，
   `size=124449325`、`sha256=73b263e7…`、
   `url=https://share.callfansai.com/cpilot/CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe`。

### 校验结果

`cmp` 两份清单一致；字段自洽校验 6 项全过（version 与 package.json 一致、size/sha256 与磁盘 exe
一致、url 指向国内源、url 文件名与 asset.name 一致、无 47 残留）。
`npm run typecheck` 通过、`npm test` **159/159**、`npm run build` 通过（783.90 kB）。
**本轮没有重新打包**，pkg13 的 exe 未改动、未作废，只更正清单产出。

### 刻意不升版本号 / 不改文件名（有依据）

`alignAssetUrl()` 归一化时取的是**旧源 url 的最后一段文件名**。存量 47 清单里的文件名是
`CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe`，服务端目录里也是同名文件。
若此时升版本戳，新 exe 会换名字，归一化后的下载地址会落到国内源上一个不存在的文件 → 404。
所以本轮保持文件名不变，运维**同名覆盖**即可，存量清单的归一化仍能命中。

代价：清单 `version` 与已装版本相同，`isNewerVersion()` 判定相等，**老用户不会自动弹更新**。
要真正把新版推给老用户，需要升版本戳重新出包，并同步更新 47 清单里的 `asset.name`
（或在服务端保留旧文件名副本）——这属于发版决策，留待拍板，未擅自做。

### 服务端替换（我做不了的部分，不含糊）

服务端是 nginx WebDAV：`OPTIONS` 返回 `Allow: ... PUT`，但匿名 `PUT` 实测 **401 Unauthorized**，
登录页也返回 `Unauthorized`。**我没有凭证，无法代传**，所以「放上去的还是原来的」这一点
本轮仍未在服务端改变；能做的是把正确的两件套交到手上：

```bash
BASE=https://share.callfansai.com/cpilot
EXE=CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe
curl -u "$WEBDAV_USER:$WEBDAV_PASS" -T "release-pkg13/$EXE" "$BASE/$EXE"
curl -sI "$BASE/$EXE" | grep -i content-length   # 应等于 124449325
curl -u "$WEBDAV_USER:$WEBDAV_PASS" -T "release-pkg13/latest.json" "$BASE/latest.json"
```

**两个文件必须一起替换**：只换清单不换 exe，摘要会对不上；只换 exe 不换清单，
下载地址仍指向 47 慢线。给凭证或让运维执行上面三条即可。

### 留到最后

1. WebDAV 账号密码（或运维代传）——给我就能把服务端那份也改掉。
2. 是否升版本戳重新出包以触发自动更新（需同步处理 47 清单的 asset.name）。
3. 上一轮列的 B1 卸载钩子、A1~A4 平台输入、未签名、真机 GUI 验收仍在，本轮未动。

---

## 15. 2026-11-30 第九轮：侧边栏图标对齐 + Loop 本地应用接入

### 用户诉求

1. 「这里的图标怎么和图标对不上？」——截图对比：参考侧边栏用的是**卡片同款彩色品牌图标**，
   CPilot 用的是 lucide 线性图标（星芒/气泡/方框/地球），且 Claude 卡片是浅底橙线，参考是橙底白芒；
2. 「左侧取消版本号显示，且和示例图中一样加粗」；
3. 解析 `Loop_0.1.22_windows_x64-setup.exe`，默认支持安装下载，`https://share.callfansai.com/loop/`
   也提供下载，版本更新检查同步做。

### Loop 安装包解析结论（实测，不是猜）

| 项 | 值 / 结论 |
| --- | --- |
| 打包形态 | NSIS 3.13（Tauri 风格命名，`asInvoker` per-user） |
| 文件版本 / 产品名 | `0.1.22` / `Loop`，语言英语(美国) |
| 大小 / sha256 | 48,470,724 B / `9deba48c5c61b35297e9df4db71466d2bb5c957879356545d4a125b37fcbc874` |
| 远端校验 | 整包下载后 sha256 与本地文件一致；nginx `ETag` 是自有摘要，不能当 sha256 用 |
| 分发目录 | `https://share.callfansai.com/loop/`，只有该 exe，**没有 latest.json / latest.yml** |
| 目录接口 | HFS 3.4.2：直接取目录返回 JS 壳页面，必须带 `?get=basic` 才是静态文件列表 |
| 图标 | PE 资源里只有 NSIS 通用安装图标（光盘+向下箭头），**没有 Loop 品牌 logo**；不冒充品牌图标，UI 用中性循环箭头 |
| 包内字符串 | 没有明文 `Loop.exe` / 安装路径 / 更新地址（压缩在 NSIS 数据块里，本机路径按常见落点列候选） |

### 落地

1. **图标统一**：新增 `src/renderer/src/components/ui/AppGlyph.tsx`，卡片/侧边栏/详情页共用一套
   彩色品牌 glyph；Claude 改为橙底白芒（与参考一致）；侧边栏应用项从 lucide 线性图标换成
   同款 20px glyph，概览/设置保留线性图标；Claude/ChatGPT/Claude Code 图标与参考图对齐。
2. **侧边栏排版**：去掉版本号小字，所有菜单项统一 `font-semibold`，行高收紧。
3. **Loop 目标注册**：`LocalTargetId` / `AppId` 加 `loop`；`targets.ts` 加 NSIS per-user 常见
   安装路径 + 开始菜单 AUMID 兜底；PowerShell 清单纳入 `Loop`；接入读写按「自管理应用」处理
   （与 DeepSeek 一样，CPilot 不代写它的配置）。
4. **安装链路**：`build/apps.json` 加 loop 条目，downloadUrl/sha256/sizeHint/latestVersion 全部来自
   整包校验过的真实文件；`manifest.ts` 合并后按分发目录刷新版本与直链；Loop 随包进入 installer manifest。
5. **版本更新检查**：新增 `src/main/install/loop-feed.ts`：`parseLoopDirectory()` 解析 `?get=basic`
   目录页里的 `Loop_<版本>_windows_x64-setup.exe`，取最高版本生成直链；`fetchLatestLoopRelease()`
   带 6s 超时，失败时保留 apps.json 写死值。版本一致时沿用已核对的 sha256，版本变化时丢弃旧摘要
   （降级为按长度校验）。新增 4 条单测，并用真实网络冒烟验证解析出 0.1.22。
6. Loop 不进概览三卡（保持参考版式），通过侧边栏进入详情页安装/更新/卸载；自动接入跳过 loop。

### 新增工具（仅开发用，不进安装包）

- `scripts/extract-exe-icon.mjs`：纯 Node 解析 PE 资源提取 ICO 主图标（无需 7z/PowerShell/.NET）；
- `scripts/ico-to-png.mjs`：纯 Node 把 ICO 位图（含调色板/AND 掩码）转 PNG。

### 验证

typecheck 通过；单测 163/163（新增 4 条 Loop 目录解析）；build 通过（782.89 kB）；
真实网络冒烟解析出 `0.1.22`；无头 Chrome 截图核对侧边栏图标/加粗/无版本号。

产物：`release-pkg14/CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe`（119 MB，
sha256 `ee758d6d50e39fefda9d4ac169917f9b06bb6891224932008b74cefc71169b5e`）。
包内 `apps.json` 五项、loop 直链与摘要齐全，`app.asar` 含 `loop-feed`/`parseLoopDirectory`
与新图标样式，渲染产物含应用 `loop`。

### 留到最后

1. Loop 的本机安装路径是按 NSIS per-user 常见落点列的候选，**未在真机安装后验证**；
   若命中不到会如实显示「未安装」，给出实际安装目录即可补进去。
2. 安装包里只有 NSIS 通用图标，没有 Loop 品牌 logo；当前用中性循环箭头占位，
   拿到官方 SVG/PNG 后可替换成品牌图。
3. HFS 目录接口 `?get=basic` 是 3.4.2 的行为，若运维换成别的静态服务，需要改 `loop-feed.ts`
   的目录解析（或提供标准 latest.json，代码会自动优先用清单里的版本）。

---

## 16. 2026-11-30 第十轮：登录后自动签发主 Key + 默认网关落地

### 用户问题

「cpilot 登录完成之后是否返回了 apikey？如果返回就需要做到默认配置，你已经做了吗？」

### 核查结论

- **登录回调没有返回 apikey**：`auth:start` 的回调只做 `exchangeCode` → `writeAuth(tokens)`，
  OAuth TokenSet 只有 access/refresh/id token；vault 保持为空。此前回答「不签发 skey」属实。
- **但服务端确实有签发接口**：`docs/08-api-mapping.md` §3 记录了
  `GET /api/v1/consumer/api-key`（hint）与 `POST /api/v1/consumer/api-key/reveal`（明文，首次自动生成）；
  实测两者无 token 均返回 **401**（端点存在且受保护，不是 404）。
- **网关地址也存在**：实测 `https://api.callfansai.com/v1/models` 无 key 返回
  401 "No api key passed in"、带假 key 返回 401 "Invalid API key provided"，确认是平台推理网关。
- 结论：**能力一直在服务端，是客户端没接**——所以"登录后自动配置"此前确实没做到。本轮补上。

### 落地

1. `src/main/api/client.ts`：`RequestOptions` 增加 `method` / `body`，`apiRequest` 支持 POST
   （日志方法名跟着走，仍不记 body / token）。
2. 新增 `src/main/api/api-key.ts`：`fetchApiKeyMeta()`、`revealApiKey()`，宽松归一化
   `key` / `apiKey` / `api_key` / `secret` 与 `data` 包裹，拿不到就返回 undefined，绝不编造密钥。
3. `src/main/local/gateway.ts`：新增 `DEFAULT_GATEWAY_URL = 'https://api.callfansai.com'`
   作为新装默认地址，`CPILOT_GATEWAY_URL` 仍可覆盖（私有部署）。
4. 登录成功后 `provisionApiKey(tokens.accessToken)`：vault 为空时调用 reveal 并写 vault；
   **失败不阻断登录**，只记日志。另加 `auth:provision-key` IPC，供老会话补签。
5. 渲染层 `ensureProvisionedKey()`：概览自动配置前先补签，再走原有
   `applyToInstalledAgents()`（备份 → 原子写 → 回读校验），老用户无需重装即可享受默认配置。
6. 新增 4 条单测（元数据归一化、POST 方法/令牌/body、多字段名兼容）。

### 验证

typecheck 通过；单测 **167/167**（新增 4 条）；build 通过（783.37 kB）。
真实端点探测确认 reveal 与网关均存在。

### 仍需真机确认

1. 真实登录后 `POST /api/v1/consumer/api-key/reveal` 的响应字段名与权限范围——
   文档记录为 `key`，代码已兼容四种常见命名，但**必须有真实账号走一遍登录才能最终确认**。
2. 网关地址 `https://api.callfansai.com` 是探测确认的端点；若平台另有正式域名，
   设 `CPILOT_GATEWAY_URL` 或在设置页改一次即可，不必重新出包。
3. 密钥轮换（`api-key/rotate`）未接；当前只在 vault 为空时签发一次。

产物：`release-pkg15/CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe`（119 MB，
sha256 `07bca71e49fc1ab43aa37c541ffb78f539db6bd3c76f6d9a0bdc74f028fc93cd`）。
包内 `app.asar` 已含 `api-key/reveal`、`provisionApiKey`、`provisionKey` 与默认网关地址。

## 17. 2026-12-01 第十一轮：登录即用（自动配置改由主进程确定执行）

### 用户问题

「之前发到的 api 接口中 有返回 apiKey 相关的信息吗？现在是需要初始化配置（环境检测、安装在前），
一旦登录，就不需要再去配置什么了。直接打开就能用。操作越简单越好。」

### 回答：接口有，而且第十轮已经接上

| 接口 | 返回 | 用途 |
| --- | --- | --- |
| `GET /api/v1/consumer/api-key` | `hint`（后 4 位）、`exists`、`keyId` | 只读元数据，界面显示尾号 |
| `POST /api/v1/consumer/api-key/reveal` | 明文 `key`（首次调用自动生成） | 写入 vault，再写进各应用配置 |

登录回调里 `provisionApiKey()` 已经在做，**真正缺的不是接口，是确定性**：原来的自动配置挂在
概览页 `useEffect` + `sessionStorage`，只有「登录后恰好停在概览页 + 应用已安装 + 尚未接入」
三个条件同时成立才跑。停在详情页、装完应用、或失败一次，就再也不会自动补。

### 落地

1. 新增 `src/main/local/autoprovision.ts`：自动配置的唯一实现（读 gateway + vault 密钥 →
   探测 → 逐个 `writeAccess`），与详情页手工接入共用备份/原子写/回读校验。
2. 新增 `src/shared/provision.ts`：纯筛选规则 `needsProvision()`——已安装、非 DeepSeek/Loop、
   未接入（`force` 才重写）、可限定单个应用。5 条单测覆盖。
3. 主进程三处触发，不再依赖用户停在哪个页面：
   - 登录成功：`finish({ ok:true })` 之后异步跑（不拖慢跳转）；
   - 安装成功：`local:install` 成功后只补刚装的那个；
   - 启动 6 秒后静默补齐（未登录无密钥时在探测前就返回，零开销）。
4. 三处共用一条串行队列，避免同一配置文件被并发写；写成功推 `local:provisioned`，
   概览收到后刷新接入状态并给一句人话。
5. 渲染层 `applyToInstalledAgents()` 改为调用主进程同一入口；设置页「应用生效」传 `force`。
6. 登录页文案去掉做不到的「安装」承诺，改为「本机已安装的应用，登录后自动完成全部配置」。

### 刻意不做首启向导

向导要求用户按步骤勾选、点下一步，与「操作越简单越好」相反。现在的顺序是：
**装应用（用户自己装或详情页装）→ 登录 → 后台自动配好 → 直接打开**。中间不需要任何点击。

### 边界（不变）

- 幂等：已接入的应用默认不重写，避免每次启动覆盖用户自己改过的配置；
- 无服务地址 / 无密钥：静默跳过，不弹技术报错；
- DeepSeek / Loop：模型与密钥在应用内填写，CPilot 不代写；
- 未安装时仍需 `build/apps.json` 的 `downloadUrl`（A3 未解），这是唯一还缺的外部输入。

### 验证

`npm run typecheck` 通过；单测 **172/172**（新增 5 条）；`electron-vite build` 通过（renderer 782.95 kB）。
产物确认 `out/preload/index.js` 含 `autoProvision`、`out/main/index.js` 含 `local:provisioned` 与 `api-key/reveal`。

## 18. 2026-12-01 第十二轮：更新提示落到标题栏 + 版本戳升级

### 用户反馈

「自动检查更新的提示呢 以及 手动触发检查更新也没有」——附设置页截图（版本行显示「检查更新 / 已是最新版本」）
与服务端目录截图（已是 `CPilot-Setup-...b75d920-x64.exe` + `latest.json`）。

### 核查结论

- 服务端 `latest.json` 的 `version` 与客户端 `app.getVersion()` **完全相同**
  （都是 `0.1.0-dev.202611260937.b75d920`），`isNewerVersion` 必然为 false：
  手动检查只会得到「已是最新版本」，自动检查（只在 `hasUpdate` 时推事件）则什么都不会显示。
  **逻辑没错，是包本身没升版本号**——第八轮为了保住「同名覆盖才命中国内源」刻意不升戳。
- 因此用户看不到任何提示，不是更新链路没接通。

### 落地

1. **标题栏「有新版本」胶囊**：`TitleBar` 订阅 `update:available`，并用 `update:last` 补一次启动时的检查结果
   （首次检查早于窗口就绪也不会丢）。有更新时在窗口按钮左侧显示「有新版本 0.1.0」，点击直接开更新弹窗；
   弹窗用 portal 挂到 body，避免标题栏拖拽区吃掉点击。
2. **手动检查有明确结果**：成功无更新 →「已是最新版本（刚刚检查）」；失败 → 红字人话；有新版本 → 显示「更新至 …」。
3. **版本戳升级**：本轮改动提交为 `d2a8fa3`，`npm run ci:version` 生成
   `0.1.0-dev.202612010204.d2a8fa3`，出 `release-pkg17`（文件名随版本变化）。
4. 验证：`compareVersions(新, 旧) = 1`、`isNewerVersion = true`、反向 `false`；typecheck / 172 测试 / build 通过。

### 需要人工完成的一步

把 `release-pkg17/` 里的 **exe 与 latest.json 一起**上传到 `https://share.callfansai.com/cpilot/`。
只传清单会让老客户端下载 404（清单描述的文件名是新的）。

产物：`CPilot-Setup-0.1.0-dev.202612010204.d2a8fa3-x64.exe`（124,452,366 B，
sha256 `36fdcae1ff72b0d8618da3697eb8b26678b458a55c3500073cffb8ef66e2d07f`）。

## 19. 2026-12-01 第十三轮：Loop 重复下载失败、模型可读名、应用运行状态与重启

### 1. Loop 重复下载失败：根因是 416，不是网络

证据（本机实测）：

- `%APPDATA%\CPilot\downloads\Loop_0.1.22_windows_x64-setup.exe` 已存在，48,470,724 B，
  sha256 `9deba48c…cbc874`，与 `build/apps.json` 完全一致——**包其实早就下完了**；
- 该文件存在 → `downloadFile()` 带 `Range: bytes=48470724-` 续传 → 服务器返回
  **416 Range Not Satisfiable**（`Content-Range: bytes */48470724`）；
- `requestOnce()` 把所有 `>= 400` 一律 reject 成「下载失败，请检查网络后重试」，于是每点一次都失败一次。

修复：

1. `requestOnce` 放行 416；`downloadFile` 遇到「416 + 本地非空」直接视为已下载完成（进度置 100%），
   交给摘要校验决定能不能装。
2. 新增 `src/main/install/reuse.ts`：安装前先按 `sha256` 复用缓存包（省掉一次 46MB）；
   摘要不符或清单没有摘要就删掉重下，杜绝下次再撞 416。
3. 校验失败自动重下一次（删文件 → 无 Range 重下 → 再校验），不再把「请再点一次」丢给用户。
4. 新增 4 条单测（不存在 / 摘要一致 / 摘要不符 / 无摘要）。

### 2. 模型名可读化

`/api/v1/public/models` 与网关 `/v1/models` 返回的都是内部 id（`claude-opus-5-5-c-max`、
`gpt-image-2.5-flare`），此前直接摆到界面上。新增 `src/shared/model-name.ts`：

- 品牌词表（Claude / GPT Image / GPT / Gemini / DeepSeek / Qwen Audio / Qwen Image / Qwen / GLM /
  MiniMax / Seedance / Seedream / Wan），更具体的排前面；
- 版本段合并（`5-5` → `5.5`）、渠道后缀（`-c-max` → `C-Max`）、缩写大写（ASR / TTS / GCP / VL）；
- 认不出的 id **原样返回**，绝不改写写进配置的原始 id。

落地位置：概览「模型消耗分布」、最近请求明细、设置页模型选择器（显示可读名 + 原始 id 小字，
搜索两者都匹配）。用平台真实的 76 个模型 id 全量验证，无遗漏品牌；5 条单测。

### 3. 应用运行状态提示 + 一键重启

配置写的是磁盘文件，应用正在运行时不会重新读，用户会以为「没生效」。

- `targets` 增加 `processNames`；`detectLocal` 末尾用**一次** `tasklist` 补全 `running`（3 秒缓存）；
- 详情页：运行中显示提示条「配置改动要重启后才会生效」+「重启应用」按钮
  （`taskkill` → 等 1.2s 避开单实例锁 → 按原方式启动）；写配置后的提示也按运行状态区分；
- 概览卡片：运行中显示「运行中 · 配置改动需重启」；
- Claude Code 是 CLI，`claude.exe` 与桌面 Claude 重名无法区分，故不参与进程检测，
  写入后提示「新开一个终端再运行 claude」。

### 验证与产物

typecheck 通过；单测 **182/182**（新增 4 + 6 条）；build 通过（renderer 788.11 kB）。
出包 `release-pkg18/CPilot-Setup-0.1.0-dev.202612010547.458df6e-x64.exe`
（124,454,352 B，sha256 `8f141182b00bb84ba73efeb0d21c0893c73a9658de8c0bbd80daac0b4e093b78`），
`latest.json` 同步生成（`release-pkg18/` 与 `dist/`）。

> 上一轮 pkg17（`...202612010204.d2a8fa3`）未上传也未作废，服务端仍是 pkg16 的清单；
> 这次只上传 pkg18 的 exe + latest.json 即可，版本号更高，能覆盖中间那一版。

---

## 20. 2026-12-10：Loop 迁到 GitHub Releases，按系统区分下载

第九轮用 HFS 目录（`share.callfansai.com/loop/?get=basic`）解析 Loop 版本，
那个目录只有 Windows 一个包、没有摘要、也没有 mac 包。官方发布现已迁到
`https://github.com/lei-q/loop-releases`，一次 release 同时挂 Windows 与 macOS 的包，
还带 `digest`（sha256）。

改动：

- 删除 `src/main/install/loop-feed.ts`（HFS 目录解析）与它的 4 条单测；
- Loop 与 AIGC Studio 合并成一条 GitHub 链路（`applyGithubLiveReleases`），
  只是 owner/repo 不同，不再各写一套；
- `github-feed.ts` 读取资产的 `digest` 与 `size`，实时下载也能带 sha256 与体积提示
  （此前实时路径只能按长度校验）；
- 白名单：Loop 的允许域名从 `share.callfansai.com` 改为 `github.com`，
  并限定 `lei-q/` 组织；`pageUrl` 改为 releases/latest；
- `build/apps.json` 的 Loop 矩阵补齐 win32-x64 / win32-arm64 / darwin-arm64 / darwin-x64。

实测（`loadInstallers` 注入平台）：Windows x64 拿 `Loop_0.1.38_windows_x64-setup.exe`、
Windows arm64 拿 `_windows_arm64-setup.exe`、macOS arm64 拿 `_macos_arm64.dmg`、
macOS x64 拿 `_macos_x64.dmg`；ia32 上 Loop 与 AIGC 都没有包（官方未出 32 位），
界面显示「暂无本平台安装包」而不是下错包。线上实时链路（真打 GitHub API）
版本、文件名、sha256 与发布资产逐位一致。
