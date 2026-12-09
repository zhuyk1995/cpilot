# CI 与出包方案（Gitee Go）

> 现状：**合并 main 自动做编译校验并把产物推到制品库** + **本地一键出 Windows 安装包**。
> 主机自动出包（自建 Windows/Mac 主机）的配置已写好但注释保留，等主机侧注册恢复再启用。

## 0. 分工

| 环节 | 谁来做 | 触发方式 | 产物 |
| --- | --- | --- | --- |
| 类型检查 + 编译 | Gitee 托管 Linux 节点 | 合并 main 自动 | `out/` → 制品库 `cpilot-out` |
| Windows 安装包 | 本地双击 `scripts\package-win.bat` | 手动 | `release\CPilot-Setup-*.exe` |
| macOS 安装包 | 暂无 Mac | — | — |

为什么这么切：Gitee 托管节点是 Linux，出不了 NSIS 安装器和 dmg；而自建主机组的 agent 注册被平台按网卡 MAC 去重挡住（详见第 4 节）。所以把「能自动的」和「必须本地/特定平台的」拆开，各走最可靠的路径。

## 1. 流水线（自动，编译校验 + 制品库）

文件：`.workflow/cpilot-ci.yml`，流水线名 `CPilot 编译校验`。
触发：push 到 `main`（PR 合入 main 会产生一次 push）。

```yaml
stages:
  - stage: ''
    name: check
    displayName: 编译校验
    steps:
      - step: build@nodejs
        name: node_build
        nodeVersion: 20          # 实际不生效，见坑 ①
        commands:
          - set -e
          - curl -fsSL https://npmmirror.com/mirrors/node/v22.14.0/node-v22.14.0-linux-x64.tar.gz -o /tmp/node.tar.gz
          - mkdir -p /opt/node && tar -xzf /tmp/node.tar.gz -C /opt/node --strip-components=1
          - export PATH=/opt/node/bin:$PATH
          - npm config set registry https://registry.npmmirror.com
          - export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
          - export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
          - npm ci --no-audit --no-fund
          - npm run build
        caches:
          - ~/.npm
        artifacts:
          - name: BUILD_ARTIFACT
            path:
              - ./out

      - step: publish@general_artifacts
        name: publish_artifacts
        dependArtifact: BUILD_ARTIFACT   # 必须是上游 artifacts 的 name
        artifactRepository: default      # 系统默认制品库
        artifactName: cpilot-out
        dependsOn: node_build
```

`npm run build` = `tsc --noEmit`（node + web 两套 tsconfig）+ `electron-vite build`，所以**类型错误和打包失败都会拦住合并**，这是流水线的核心价值。

实测：首次约 2 分钟（含下载 electron），缓存命中后 **38 秒**。

### 坑 ①　托管镜像里没有 Node

日志：

```
ptk: ensure Node.js 22: package is not present in supernode catalog: standard/node/22
node: command not found
```

探测发现 `/mnt/pipeline-tools/standard/` 下只有 `pnpm/10`、`yarn/1.22.22`，**没有 `node` 目录**。所以 `nodeVersion` 填 20 还是 22 都没用——`ptk ensure` 装不上。

解法：自己下载 Node 官方二进制解压到 `/opt/node` 并 `export PATH`。注意 `export` 必须写在**独立的一行命令**里，因为它和后续命令跑在同一个 shell 脚本中，这样才对后面的命令生效。

### 坑 ②　`npm config set` 不能写自定义 key

日志：

```
npm error `electron_mirror` is not a valid npm option
```

npm 10 会对未知配置项直接报错退出（写在 `.npmrc` 里没问题，只是 CLI 命令不行）。electron 的镜像必须用环境变量：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

### 坑 ③　`artifacts` 和「制品库」是两回事

| | 暂存构建物 `artifacts` | 制品库 |
| --- | --- | --- |
| 产生方式 | 步骤里声明 `artifacts:` | 额外一个 `publish@general_artifacts` 步骤 |
| 存在哪 | 本次构建上下文，打包成 zip | 独立仓库 |
| 保留 | 约 7 天自动清理 | 长期保存、有版本 |
| 用途 | 同流水线下游步骤引用 | 随时手动下载 |

只写 `artifacts` 时，`产出暂存` 那步会打绿勾，但「制品库」页面里什么都看不到——这是两个不同的地方。

**制品库入口不在仓库左侧导航里**（那排只有 概览/代码/代码评审/…/报表/仓库设置）。找它：

1. Gitee Go 主页面顶部 tab：`流水线` / `制品库` / `计费`
2. 或流水线详情页右上「制品库管理」

上传成功的判据是日志里这两行，跟界面有没有入口无关：

```
Artifact repo: "default"
Artifact cpilot-out uploaded successfully!
```

如果几处都找不到，是当前套餐未开通制品库视图——上传依然生效，只是没有下载界面，不影响流水线。

另外注意：`out/` 是**编译产物**（JS/HTML），不是安装包。安装包需要 electron-builder 在 Windows 上打，CI 里产不出来。

## 2. Windows 安装包（本地，一键）

双击 `scripts\package-win.bat`：

```
[0/6] 预检            # 清 release\win-unpacked* 残留，删不掉也不阻塞
[1/6] npm ci
[2/6] version         # 快照：0.1.0-dev.<提交时间>.<短哈希>；release：沿用 package.json
[3/6] npm run build
[4/6] electron-builder -> build-out\<版本>\   # 每次独立目录，避免旧句柄卡住
[5/6] 复制 exe / blockmap 到 release\
[6/6] 生成 latest.json      # notes 取自 CHANGELOG.md 第一条，再复制到 release\
```

两种出包方式：

| 用法 | 版本号 | 产物 | 用途 |
| --- | --- | --- | --- |
| 双击 `package-win.bat` | `0.1.0-dev.<提交时间>.<短哈希>` | `CPilot-Setup-0.1.0-dev.202611251147.abcec51-x64.exe` | 内部验证，看得出对应哪个提交 |
| `package-win.bat release` | `package.json` 里写的 `0.1.0` | `CPilot-Setup-0.1.0-x64.exe` | **对外发布**，不带时间戳与哈希 |

发布正式版：先把 `package.json` 的 `version` 改成正式号（如 `0.1.1`），
在 `CHANGELOG.md` 顶部加一条同版本号的说明，然后跑 `package-win.bat release`。
也可以 `npm run ci:version -- --set 0.1.1` 指定版本（会直接改写 package.json）。

完成后自动打开 `release\`，一次产出**可直接上传的两个文件**：

```
CPilot-Setup-0.1.0-x64.exe
latest.json
```

`latest.json` 里的 `notes` 就是更新弹窗要显示的内容，所以**出包前先在 `CHANGELOG.md` 顶部写一条**
（脚本会检查日期是否为今天、版本主线是否对得上）。上传顺序仍是「先 exe 后 latest.json」。

首次运行会被 SmartScreen 拦（未签名）：点「更多信息」→「仍要运行」。

## 3. macOS 安装包

必须有 Mac。三条路：借一台 Mac 跑 `npm run dist:mac`、租云 Mac、或等能访问 GitHub 用 `macos-latest`。

dmg 未签名时首次打开需右键「打开」→「仍要打开」，或 `sudo xattr -cr /Applications/CPilot.app`。

## 4. 想恢复「合并即出安装包」时

`.workflow/cpilot-ci.yml` 底部已备好 Windows + macOS 两个 `shell@agent` 阶段，启用条件：

1. 主机组里的 agent 能稳定在线
2. 去掉对应行行首的 `#`
3. `hostGroupID` 与主机组标识一致（当前写的是 `win-builder2`）

### 主机侧的四个坑

**① YAML 的 stages 层级**

```yaml
stages:
  - stage: ''        # 空值占位
    name: build_win  # 与 stage 同列
    steps:           # 与 stage 同列
```

写成 `- stage:` 再往下缩进 `name`/`steps`，平台会报：

```
[配置结构错误] 位置: stages[0].steps - stages[0] 的 steps 配置缺失或格式错误
```

**② 主机组类型决定能加什么机器**

| 类型 | 能加的主机 |
| --- | --- |
| 局域网导入 | 只有 Linux（添加按钮显示「+ 添加 Linux 主机」） |
| 自主导入 | Linux / Windows / macOS（命令逐台添加） |

**③ 一台机器只点一次「添加主机」**

平台按网卡 MAC 去重。重复点会生成多个 token，之后注册一律被拒：

```
failed to register agent: status 400
{"msg":"Agent has been deleted or duplicated, please wait","data":"REJECT"}
```

撞上之后只能等平台释放（十几分钟起），期间流水线报 `agents not available`。改主机组名、删组重建都会让已注册的 uuid 失效，需要重新领一条安装命令。

**④ agent 不能随手启动**

agent 必须是独立常驻进程。用脚本或会话临时拉起，父进程退出时会被一起回收。桌面已有 `启动GiteeAgent.bat`（含开机启动目录副本），双击运行、窗口最小化常驻。

## 5. 版本号规则

```
<package.json 基础版本>-dev.<提交时间 UTC yyyyMMddHHmm>.<短哈希>
0.1.0  →  0.1.0-dev.202611251147.abcec51
```

`scripts/ci-version.mjs` 只读 git 元数据，不依赖构建时间，所以同一提交重复构建版本号不变，多机构建结果也一致。正式发版时把 `package.json` 改成 `0.1.1` 并打 `v0.1.1` tag。

发版到 Gitee Release（客户端靠它感知升级）：

```bash
set GITEE_TOKEN=xxxx
node scripts/publish-release.mjs --tag v0.1.1 --file release/CPilot-Setup-0.1.1-x64.exe
```

完整链路、版本比较规则、私有库取版本的两种方案见 [10-update-detection.md](./10-update-detection.md)。

## 6. 已清理

- `Jenkinsfile`：最早按 CODING 写的，平台不对，已删除
- `.workflow/流水线-2026*.yml`：平台新建流水线时自动生成的副本，内容重复、极易改错文件，已删除，只保留 `cpilot-ci.yml`
- `C:\Users\84585\gitee-go-runner`（无扩展名）：误下的 Linux arm64 版 agent，与 `.exe` 不是一回事，可删

## 7. 打包失败排查（2026-11-25 实测）

三条独立的问题，都出现在同一台机器上：

### ① `EBUSY: unlink ...\win-unpacked.tmp\resources\default_app.asar`

**现象**：换任何输出目录（`release`、`release-dist`）都在同一个文件上失败，且目录是全新的。

**原因**：文件在解压出来的瞬间被系统级扫描（杀软 / DLP 代理）锁定，`unlink` 返回 EBUSY。项目目录 `D:/cpilot` 这条路径上尤其容易触发。

**可行解**：把输出目录放到用户目录下，一次通过：

```bash
npx electron-builder --win --publish never \
  -c.directories.output="C:/Users/<你>/cpilot-dist"
```

生成后再把 exe 复制回 `release/` 即可。根治办法是把这个项目目录加入杀软/DLP 排除项。

### ② `node-safe-delete-shim` 拦截 `fs.rm`

**现象**：报错栈里出现 `node-safe-delete-shim.cjs`（来自开发工具注入的 `NODE_OPTIONS`），electron-builder 解压阶段的清理被判定为不安全删除并直接抛错。

**可行解**：为打包命令清空 `NODE_OPTIONS`：

```bash
NODE_OPTIONS="" npx electron-builder --win --publish never
```

### ③ `release\win-unpacked.tmp` 残留删不掉

**现象**：`Remove-Item` 报 `SAFE_DELETE_FAIL_CLOSED` / `trash-failed`。

**原因**：目录里有文件被占用（同 ①）。`scripts\package-win.bat` 已在构建前尝试清理并给出提示，但占用未解除前删不掉，重启后清理最省事。


### ④ 沙箱环境下「不绕过 shim 也能出包」（2026-11-27 实测）

前面 ② 的解法是清空 `NODE_OPTIONS`，等于关掉安全删除垫片。如果不想动它，可以绕开所有删除动作：

```bash
# 1) 提前装好运行时（约 16s）
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
# 2) 用「解压好的运行时目录」打包，跳过 electron 压缩包的解压与临时目录清理
#    输出目录换新的，避免 emptyDir 触发删除
npx electron-builder --win --publish never \
  -c.electronDist=node_modules/electron/dist \
  -c.directories.output=release-pkg-3
```

仍会卡在 locale 裁剪（`electronLanguages` 要删 50 个 `*.pak`，触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`）。
本地出包时清空 `NODE_OPTIONS` 即可（垫片不加载就不会拦），**不要为此删掉 `electronLanguages`**：

```bash
NODE_OPTIONS="" npx electron-builder --win --publish never \
  -c.directories.output=release-pkg-3
```

产物：`release-pkg-3/CPilot-Setup-<version>-x64.exe`（约 108MB，未签名）。

> ⚠ `-c.electronDist=node_modules/electron/dist` **只能用于单架构出包**。
> 那个目录只含宿主架构（本机 x64）的运行时；同时出 ia32 / arm64 时会被塞进一个跑不起来的
> x64 运行时，包能装但双击打不开。多架构一律让 electron-builder 按 `${arch}` 自己下载，
> 国内配 `ELECTRON_MIRROR`。`electron-builder.yml` 里已刻意不写该字段。

### 已确认可用的完整命令

最省事的一条（推荐，输出 `release-pkg-<version>/` 并自动生成清单）：

```bash
npm run release:win                 # 快照版（0.1.6-dev.<时间>.<哈希>，仅内部验证）
npm run release:win -- --release    # 正式版：沿用 package.json 当前版本
npm run release:win -- --set 0.1.7  # 正式版：先把版本改成 0.1.7 再出包
```

### 多架构：Windows 三个包 + macOS 两个包

```bash
npm run release:win                      # x64 + ia32 + arm64（默认）
npm run release:win -- --arch x64        # 只出本机架构
npm run release:win -- --arch x64,ia32   # 指定组合
```

`release:win` 的终检按「本次要出的架构」逐个核对：每个架构都要有对应的
`CPilot-Setup-<版本>-<arch>.exe`，且 latest.json 里每条 size/sha256 与磁盘现算一致。

**ia32 是硬约束**：Electron 44 起移除了 32 位 Windows 运行时，所以 `electron` 停在
`43.9.2`（最后一个支持 ia32 的大版本，仍在官方支持窗口内）。升级 Electron 前先确认
是否还要 32 位包——不要这一档就把 `electron-builder.yml` 的 `win.target.arch` 里的
`ia32` 一并删掉，否则每次出包都会因为找不到 32 位运行时失败。

**macOS 包本机出不了**：electron-builder 拒绝在 Windows 上打 dmg。mac 包必须由
GitHub Actions 的 `macos-latest` 出，见 §9。

> 2026-12-08 更新：`release:win` 收敛为一条命令的完整流水线，替代过去 5 步手工操作
> （commit → ci:version → build → electron-builder → manifest——顺序颠倒会产出
> 版本号与文件名不一致的包，第八轮踩过）。现在脚本内部按死顺序执行并内置防呆：
>
> 1. 校验工作区干净（快照版本的哈希/时间戳必须对应已提交代码）；
> 2. 先定版本再构建（`--release` / `--set <版本>` 透传给 ci-version）；
> 3. `npm run build`（类型检查 + 产物）；
> 4. 打包前先清空输出目录（防上一版 exe 混入本次清单）；
> 5. `make-update-manifest` 对着当次产物目录生成 latest.json（内部带回读校验）；
> 6. 终检：package.json 版本 ↔ exe 文件名 ↔ latest.json 三方一致，
>    size/sha256 从磁盘现算比对，任一不符整次出包判失败；
>    结束打印上传清单（exe + latest.json 两个文件缺一不可）。
>
> 手动等价命令仅剩应急用途，正常出包不要绕过流水线：

```bash
npm run ci:version && npm run build
NODE_OPTIONS="" npx electron-builder --win --publish never \
  -c.directories.output="C:/Users/<你>/cpilot-dist"
```

> 2026-12-03 更新：`electron-builder.pkg.yml` 已删除。它只是 `electron-builder.yml` 的手抄副本，
> 且漏了 `nsis.include`（卸载还原钩子），输出目录还写死成 `release-pkg18`。
> 现在仓库里只有一份打包配置，输出目录在命令行（`-c.directories.output`）或由 `npm run release:win` 传入；
> `release-*` 仍然整体 ignore。换机器或上 CI 只需 clone 仓库，不再缺文件。
>
> 若本机出包又卡在 locale 裁剪，先清空 `NODE_OPTIONS` 再跑，
> 或先把 `node_modules/electron/dist/locales` 裁到两个 pak；
> **不要把该字段再删掉**——那会 55 个语言包（49MB）重新进包，见 §8。

## 8. 安装包体积（2026-12-02 实测）

**结论：`< 80MB` 在 Electron 45 上做不到。** 不是配置问题，是运行时体积地板（降到 43 只为支持 ia32，体积同量级）：
`CPilot.exe` 本身 238.4MB，用与 NSIS 相同的 LZMA 实测压缩后仍有 **71.1MB**，
再加上 Chromium 必需资源（`resources.pak` 12.8MB 且**完全不可压缩**、`icudtl.dat` 3.2MB），
任何功能完整的包都在 100MB 上下。

### 已做的两项（-10.9MB）

| 项 | 改前 | 改后 | 说明 |
| --- | --- | --- | --- |
| `app.asar` | 39.4MB（5153 个文件） | **0.98MB** | `lucide-react` / `react*` / `react-router*` 从 `dependencies` 移到 `devDependencies`——它们早已被 Vite 打进 renderer chunk，之前是**整包重复**进了 asar |
| `locales/` | 49MB / 55 个 pak | **1.2MB / 2 个** | `electronLanguages: [zh-CN, en-US]`；旧本地副本曾漏掉这个字段 |
| 安装包 | 118.7MB | **107.8MB** | 解包体积 397MB → 311MB |

> 注意 `lucide-react` 本身 48MB，但**按需打包是好的**：renderer chunk 里搜不到任何未使用的图标名，
> 整包体积 806KB。它的问题只是「被当成运行时依赖又打了一遍」。

### 不要再动的地方

- `resources.pak`（12.8MB）：实测 LZMA 压缩比 1.00x，是 Chromium 的 UI 资源，删了界面直接崩；
- `icudtl.dat`（11MB → 3.2MB）：国际化数据，删了中文输入/排序出错；
- `d3dcompiler_47.dll`：ANGLE 编译 HLSL 用，删了硬解/硬件渲染退化；
- `LICENSES.chromium.html`（5.5MB → 约 1.2MB）：Chromium 的许可证聚合文件，删了是合规问题；
- `ffmpeg.dll`：音视频能力，Electron 启动时会探测。

### 可选但有权衡（能再省约 10MB，不推荐默认开）

| 文件 | 原始 | 压缩后 | 代价 |
| --- | --- | --- | --- |
| `dxcompiler.dll` | 25MB | 6.9MB | WebGPU / Dawn 的 shader 编译器；不用 WebGPU 时可去掉，但 `--disable-gpu` 之外的 GPU 路径行为需真机验证 |
| `vk_swiftshader.dll` / `vulkan-1.dll` | 6.2MB | 约 2.1MB | 无 GPU 环境（虚拟机、远程桌面）的软件渲染回退 |

### asar 压缩 / brotli 预压缩的评估

- **asar 不是压缩**，只是把文件打成一个容器（无压缩），体积由 `compression` 决定，已是 `maximum`（NSIS LZMA solid）；
- **brotli 预压缩对安装包无益**：NSIS 会对整包再做一次 LZMA，已压缩的数据只会变成「不可压」，
  包反而变大，还多一次解压开销。brotli 只在「HTTP 直接分发单个文件」时有意义（例如以后把
  renderer 拆成远程资源）。

### 真正该优化的是「更新要下多大」，不是「安装包多大」

安装包里 71MB 是那个不会变的 Electron 运行时，每次更新都重下它是纯浪费。
`electron-builder` 已随包产出 `.blockmap`（块级哈希表），按块比对即可只下差异：

- 实测 118.7MB → 107.8MB 这两版之间：5435 个块里 5397 个可复用（**99.3%**）；
- 差分实际只需下载 **0.67MB**（+ 117KB blockmap），而不是 107.8MB。

要落地需要把现在的整包下载换成「拉 blockmap → 按 Range 取缺失块 → 拼装 → 校验 sha256」，
属于独立的更新改造，建议作为下一步（收益远大于继续抠安装包体积）。

## 9. tag 触发的 GitHub Actions 出包（2026-12-09）

`.github/workflows/release.yml`：推 `v*` tag 即出全套制品。

| 任务 | 运行器 | 产物 |
| --- | --- | --- |
| `win` | windows-latest | `CPilot-Setup-<版本>-x64.exe` / `-ia32.exe` / `-arm64.exe` |
| `mac` | macos-latest | `CPilot-<版本>-x64.dmg` / `-arm64.dmg` |
| `publish` | ubuntu-latest | 汇总 `latest.json` + 建 GitHub Release |

```bash
npm run ci:version -- --set 0.1.7   # 先把版本写进 package.json 并提交
git tag v0.1.7 && git push github v0.1.7
```

要点：

- 版本号在 CI 里由 tag 反推（`ci-version --set "${tag#v}"`），所以 tag 与 package.json 必须同步，
  否则装好的应用 `app.getVersion()` 与清单版本不一致，会反复提示更新；
- 清单里的下载地址是 `https://github.com/<owner>/<repo>/releases/download/v<版本>/`，
  与 Release 资产目录严格对应，客户端拿到清单就能直接拼出文件 URL；
- mac 包未签名/未公证（`identity: null`、`notarize: false`），首次打开要右键 →「打开」；
- 国内用户直连 GitHub 慢，`build/update-feed.txt` 仍指向静态源；GitHub Release 负责**出包与归档**，
  需要走 CDN 时把同一批文件再传一份到静态源即可（清单是同一份，不用重新出包）。
