# macOS 支持：平台分流与预演结论

> 记录时间：2026-12-02
> 背景：CPilot 与它管理的 Loop、AIGC Studio 都同时支持 Windows 与 macOS，
> 但开发与联调一直在 Windows 上做，macOS 分支从来没跑过。
> 这份文档记录「代码层做了哪些平台分流」「哪些已经在 Windows 上预演过」
> 「哪些必须等 mac 真机才能确认」。

## 一句话结论

**下载源、探测路径、运行状态、安装/卸载、自动更新这五条链路都已按平台分流**，
Windows 上通过注入 `{ platform: 'darwin', arch: 'arm64' | 'x64' }` 跑通了选择逻辑
（418 项测试全绿）。但**真机行为（dmg 挂载、Gatekeeper、`~/Library` 读写、
pkg 提权、pkill 重启、图标与签名）只能在 mac 上验**，本机无法覆盖——
截至 2026-12-10 仍**没有一次 mac 真机记录**，见「五之二」。

## 一、为什么之前会在 mac 上下到 Windows 包

三处写死，彼此独立，任何一处都足以出事：

| 位置 | 原实现 | 后果 |
| --- | --- | --- |
| `build/apps.json` | Loop / AIGC 只有一条 `win-x64` 直链 | mac 照单全收 |
| `loop-feed.ts` | 文件名正则写死 `_windows_x64-setup.exe` | 目录里有 dmg 也认不到，回落到那条 exe |
| `github-feed.ts` | `AIGC_ASSET = /-win-x64\.exe$/i` | 同上 |

另外还有三处不是「下错包」但同样致命：

| 位置 | 原实现 | 后果 |
| --- | --- | --- |
| `detect.ts` | 清单为空就标 `pending`（Windows 上是对的） | mac 没有 MSIX，清单永远为空 → Claude/ChatGPT **永久「检测中…」** |
| `process.ts` | `listRunningProcesses` 非 win 直接返回空集 | 永远「未运行」 |
| `process.ts` | `killByName` 非 win 直接 return | 重启杀不掉进程，撞单实例锁 |

## 二、改法：平台决策集中到一处

新增 `src/main/install/platform.ts`，所有平台判断收敛成纯函数，
**env 作为参数注入**（默认取 `process.platform` / `process.arch`）：

```ts
currentEnv()        // { platform: 'darwin' | 'win32' | 'linux', arch: 'arm64' | 'x64' }
assetPlatform(name) // 从文件名判平台：dmg/pkg → darwin，windows/win-x64/exe → win32
assetArch(name)     // arm64 / x64 / any
assetMatches(name, env)
pickDownload(entry, env)   // 平台矩阵 → 该平台的下载项
pickBestAsset(names, env)  // 多个候选时按格式优先级挑
```

这样在 Windows 上就能用单测把 mac 分支整条跑一遍，不必等真机。

### 硬闸门：矩阵里没有该平台，就不下载

```ts
// 有 downloads 矩阵时只认矩阵；没有这个平台的键 → unsupported-platform
// 绝不回落到平铺的 downloadUrl（那条几乎总是 Windows 直链）
```

`pickDownload` 返回三种状态，界面据此说不同的话：

| 状态 | 含义 | 界面 |
| --- | --- | --- |
| `ok` | 有本平台的包 | 「下载安装」 |
| `unsupported-platform` | 清单明确没有本平台的包 | 「暂无本平台安装包」（禁用）+ 列出已有平台 |
| `none` | 压根没有直链 | 「安装包准备中」 |

**「平台没有」和「还没准备好」必须分开**，否则用户会一直点重试。

### 架构方向不能反

```
Apple Silicon  → arm64 优先，可以降级到 x64（Rosetta）
Intel Mac      → 只接受 x64，拿到 arm64 包等于装上打不开
```

这条规则修掉了一个**已存在的真实 bug**：`update/feed.ts` 的 `pickAsset`
在架构不匹配时会 `return wanted[0]`，也就是 **Intel Mac 会自动下到 arm64 的 dmg**。
现在没有匹配项就返回 `undefined`（界面提示暂无可用更新），不再蒙一个。

## 三、逐层现状

| 层 | macOS 行为 | 验证方式 |
| --- | --- | --- |
| 下载源 | 按 `downloads` 矩阵取本平台包；Loop 目前只有 Windows 包 → 明确「暂无」 | 单测：`manifest-platform.test.ts` 6 条 |
| 版本检查 | Loop 目录解析放宽为「所有平台的包按平台筛」；GitHub 按 dmg > pkg > zip 优先 | 单测：`platform.test.ts` 10 条 |
| 应用探测 | 扫 `/Applications` 与 `~/Applications` 下的 `.app`；版本读 `Info.plist` | 单测断言候选路径；真机待验 |
| 运行状态 | `ps -axo comm=` 取全表，取 basename 精确匹配 | 单测：`parsePsComm` 2 条 |
| 重启 | `pkill -x <name>` → 等 1.2s → 按原路径打开 | **未验证**（真机） |
| 安装 dmg | `open <dmg>` 挂载，提示拖到「应用程序」 | **未验证**（真机） |
| 安装 pkg | `installer -pkg ... -target /`，osascript 提权 | **未验证**（真机） |
| 卸载 | `.app` 移到废纸篓（可恢复），不是 `rm` | **未验证**（真机） |
| 自动更新 | 清单没有本机包时 `hasUpdate=false`（2026-12-10 修：原先只看版本号，mac 会误报「新版本」但按钮禁用） | 单测：`feed.test.ts` 16 条 + `updater.test.ts` 8 条（含 mac 拿 win32 清单的用例）；用真实线上清单验过 |

## 四、平台资源现状（2026-12-02 实测）

### AIGC Studio v0.4.42（GitHub Releases）

资产齐全，三个平台都有；清单里取的是 dmg：

| 平台 | 文件 | 大小 | sha256（前 16 位） |
| --- | --- | --- | --- |
| Windows x64 | `AIGC-Studio-0.4.42-win-x64.exe` | 137.5 MB | `b4016581e40fa62b` |
| macOS arm64 | `AIGC-Studio-0.4.42-mac-arm64.dmg` | 144.2 MB | `6bfd09d791fff4e7` |
| macOS x64 | `AIGC-Studio-0.4.42-mac-x64.dmg` | 155.9 MB | `0a4272acae12525c` |

哈希取自发布的 `SHA256SUMS.txt`，与文件逐一对过。

### Loop 0.1.38（GitHub Releases）

官方发布已迁到 `https://github.com/lei-q/loop-releases`，两个系统都有包：

| 平台 | 文件 | 大小 | sha256（前 16 位） |
| --- | --- | --- | --- |
| Windows x64 | `Loop_0.1.38_windows_x64-setup.exe` | 47.8 MB | `ef4623f83cb89d98` |
| Windows arm64 | `Loop_0.1.38_windows_arm64-setup.exe` | 40.7 MB | `c734b7bdad659940` |
| macOS arm64 | `Loop_0.1.38_macos_arm64.dmg` | 48.9 MB | `adeac50a38a33624` |
| macOS x64 | `Loop_0.1.38_macos_x64.dmg` | 52.9 MB | `265060e0485bbf7c` |

哈希取自 GitHub API 的资产 `digest` 字段，与文件逐一对过。
`share.callfansai.com/loop/` 那个 HFS 目录（只有 Windows 一个包、无摘要）已不再使用。

## 五、macOS 上的已知限制（不是 bug，但要预期）

1. **DeepSeek 没有 mac 安装包直链**：官方没给稳定直链，界面显示「安装包准备中」，
   不会把用户丢到外部下载页。（Loop 与 AIGC Studio 现在都有 mac 包，见上节。）
2. **Claude / ChatGPT 没有直链**：两端都一样，走官网下载。
3. **`claude` 同名**：mac 上 Claude Code 的可执行文件也叫 `claude`，
   开着终端时桌面 Claude 可能被判成「运行中」。后果只是多一条「重启才生效」提示，
   不会误操作；彻底区分需要按 `.app/Contents/MacOS/` 路径判断，见「后续」。
4. **未签名 / 未公证**：`electron-builder.yml` 里 `identity: null`，
   首次打开需要右键 →「打开」，或 `sudo xattr -cr /Applications/CPilot.app`。
   正式对外发布前必须补 Developer ID 签名与公证，否则用户会被 Gatekeeper 拦住。
5. **dmg 不做静默安装**：只挂载并提示拖拽。自动拷贝到 `/Applications` 在无 mac 的
   情况下无法验证权限与同名覆盖行为，宁可交给 Finder。

### 自动更新：mac 上不再误报（2026-12-10 修）

清单 `share.callfansai.com/cpilot/latest.json` 目前**只有 win32 资产**。
原来的判断只看版本号，于是 macOS 上：

| 现象 | 原因 |
| --- | --- |
| 标题栏挂出「新版本 0.1.6」 | `hasUpdate = isNewerVersion(...)`，没看 `pickAsset` 结果 |
| 托盘菜单多一条「更新至 0.1.6」 | 同上，`onAvailable` 照常推送 |
| 点开弹窗按钮禁用 | `asset === undefined`，按钮 `disabled={!result.asset}` |
| 设置页「检查更新」报错 | 走 `failureText`，显示「没有适合本机的安装包」 |

用户看到「能升级」却永远升不了。现在 `hasUpdate = 版本更新 && 本机有包`，
mac 上的结论是 `hasUpdate=false`、`code=update_asset_missing`，
界面照旧显示「检查更新」按钮，点一下得到「已是最新版本」。
缺包的事实留在日志与 `code` 里，供诊断用，不再推到界面上。

真机可复现的判据：mac 上设置 → 版本 →「检查更新」，不应出现红色错误，
标题栏不应出现「新版本」胶囊。

### 配置落点（代码层已断言，真机仍需写一次）

| 应用 | macOS 落点 | 状态 |
| --- | --- | --- |
| Claude 桌面端 | `~/Library/Application Support/Claude/configLibrary/<appliedId>.json` | 路径由 `claudeDataDirsFor('darwin', …)` 断言；真机写入未验 |
| ChatGPT | `~/.codex/config.toml`（两端同一相对位置） | 同上 |
| Claude Code | `~/.claude/settings.json`（两端同一相对位置） | 同上 |

`claudeDataDirsFor` 是纯函数，`targets.test.ts` 里直接断言 mac 只有一处
（没有 Windows 的 `Claude-3p` 变体），并锁住 ChatGPT 不许改到
`Application Support`——那边官方没有这个目录。

## 五之二、这台机器（Windows）验不了的部分

以下四项必须 mac 真机，本仓库当前**没有**任何一次真机记录：

| # | 验证点 | 为什么 Windows 上验不了 |
| --- | --- | --- |
| 1 | dmg 能否挂载、拖拽安装 | 需要在 mac 上 `open` 挂载 HFS+/APFS 镜像；Windows 无对应行为 |
| 2 | Gatekeeper 拦截提示与绕过 | 需要真实 `com.apple.quarantine` 属性与 Gatekeeper 判定 |
| 3 | `~/Library/Application Support` 读写 | 需要在真实 mac 上让 Claude 生成 `configLibrary`，再写回读 |
| 4 | 自动更新跳过 | ✅ **已在 Windows 上验完**：用真实线上清单跑 `createUpdater({platform:'darwin'})`，`hasUpdate=false` |

第 4 项之所以能提前验：更新链路里平台是注入参数，`pickAsset` 也是纯函数，
用线上 `latest.json`（只有 win32 资产）+ `platform:'darwin'` 就能得到 mac 的真实结论。
第 1–3 项依赖真实文件系统与系统策略，没有等价替代。

## 六、mac 真机验收清单

按顺序做，每步都有明确的判据：

```bash
# 1. 出包（必须在 mac 上，Windows 交叉打不出 dmg）
npm ci
npm run ci:version -- --set 0.1.2      # 或 --release
npm run build
npx electron-builder --mac --publish never
# 产物：release/CPilot-0.1.2-arm64.dmg、release/CPilot-0.1.2-x64.dmg
```

| # | 操作 | 预期 |
| --- | --- | --- |
| 1 | 双击 dmg，拖 CPilot 到「应用程序」，首次打开 | 若被 Gatekeeper 拦，右键「打开」可进 |
| 2 | 打开后看概览 | Claude/ChatGPT **不能**停在「检测中…」（本次修的就是这个） |
| 3 | 装一个 AIGC Studio | 下载的是 `.dmg`（不是 exe），约 144/156MB；sha 与清单一致 |
| 4 | 应用详情页看 Loop | 显示「暂无本平台安装包（现有：Windows）」，按钮禁用 |
| 5 | 打开 Claude，回 CPilot 看概览 | 出现「运行中 · 配置改动需重启」，状态点是绿的 |
| 6 | 详情页点「重启应用」 | Claude 先退出，约 1.2s 后重新弹出；`ps` 里 PID 变了 |
| 7 | 详情页点「卸载」 | AIGC Studio 进废纸篓（可恢复），不是直接消失 |
| 8 | 设置 → 版本 | 版本号与 CFBundleShortVersionString 一致 |
| 9 | 托盘图标 / Dock 图标 / 任务栏 | 都是钥匙孔（不是字母 C，也不是旧图标） |
| 10 | 从系统卸载 CPilot | 各应用配置被还原（走的是另一套 NSIS 钩子，mac 上没有对应实现，见下） |

第 10 条要特别说明：**系统级卸载的还原钩子是 NSIS 的，mac 上没有等价机制**。
mac 上删除 `.app` 不会触发任何清理，`~/.claude/settings.json` 等会残留。
如果这条重要，需要在应用内提供「卸载前还原」的显式入口（Windows 已有）。

## 七、后续可做（按性价比排序）

1. **签名与公证**：不解决就发不出去，优先级最高。需要 Apple Developer 账号。
2. **mac 卸载前还原**：在应用内加「卸载 CPilot」入口，先把配置还原再提示删 `.app`。
3. **`claude` 精确判据**：进程集合里保留完整路径，按 `.app/Contents/MacOS/` 过滤。
4. **dmg 自动安装**：`hdiutil attach` → 找 `.app` → 拷贝 → `detach`，
   需要真机确认权限与同名覆盖。
5. **Intel 包体积**：x64 dmg 156MB vs arm64 144MB，主要是 Chromium 双架构，
   可以考虑 universal 单包（更大但只需维护一个）。

## 八、验证命令速查

```bash
# 平台决策与清单解析（在 Windows 上就能跑，预演 mac）
node --test src/main/install/platform.test.ts
node --test src/main/install/manifest-platform.test.ts

# 更新器按平台选题（含架构降级方向）
node --test src/main/update/feed.test.ts

# 本机真实探测（含 fast / full 两阶段耗时）
npm run probe:detect
```

`manifest-platform.test.ts` 里每个用例都显式写了「这是模拟哪台机器」，
新增平台相关逻辑时先在这里加一条，比真机试错便宜得多。
