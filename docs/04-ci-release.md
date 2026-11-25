# 合并到 main 自动出 Windows / macOS 安装包（Gitee Go）

> 落地方式：Gitee Go 流水线（`.workflow/cpilot-ci.yml`）+ 两个自定义主机组，各接入一台 Windows / macOS 主机。
> 触发：push 到 `main`（合并请求合入 main 就是一次 push）→ 自动出快照版安装包。

## 1. 一条绕不过去的硬约束

| 目标平台 | 产物 | 必须在哪种机器上构建 | 原因 |
| --- | --- | --- | --- |
| Windows | `.exe`（NSIS 安装器） | Windows | NSIS 打包、exe 资源写入依赖 Windows 工具链 |
| macOS | `.dmg` | macOS | 依赖系统自带 `hdiutil`、`codesign`，Linux/Windows 都没有 |

Gitee 的**托管构建节点是 Linux**，只能跑 `npm run build` 这类编译，出不了 nsis 安装器和 dmg。所以必须走 Gitee Go 的**主机组**（自建构建节点），Windows 和 macOS 各一台。

好消息是官方文档明确支持：主机管理里「Linux 主机支持命令逐台添加和文件批量导入，**Windows 主机和 Mac OS 主机仅支持通过命令逐台添加**」。

## 2. 仓库里已经改好的东西

| 文件 | 作用 |
| --- | --- |
| `.workflow/cpilot-ci.yml` | 流水线定义：两个 stage，分别用 `shell@agent`（主机执行插件）在 `win-builder` / `mac-builder` 主机组上跑完整构建 |
| `scripts/ci-version.mjs` | 快照版本号打戳，只读 git 元数据，两台主机算出的版本号完全一致 |
| `package.json` | 新增 `ci:version`、`dist:win:ci`、`dist:mac:ci`（带 `--publish never`），补了 `author` |
| `electron-builder.yml` | Windows 产物名去空格；mac 显式 `identity: null` + `notarize: false`，没证书也不中断 |

## 3. Gitee 上要做的 6 步

### Step 1　开通 Gitee Go

仓库页 → 「服务」或 DevOps 入口 → Gitee Go，按提示授权开通（注意计费规则）。

### Step 2　建两个主机组

「管理 → 功能设置 → 主机管理 → 新建主机组」，类型选**公网主机**或局域网导入：

1. 建一个组，标识填 `win-builder`，仓库作用域选 `cpilot`
2. 再建一个组，标识填 `mac-builder`，同样关联 `cpilot`

> 标识必须和 yml 里的 `hostGroupID` 一致，否则流水线找不到机器。

### Step 3　把两台机器接进去

在每个主机组里点「添加主机」，复制页面给的命令，到目标机器的终端里执行（Windows 用 CMD/PowerShell，mac 用 Terminal），执行完页面上会出现这台主机，勾选加入。

主机上的环境要求：

| 项 | Windows 主机 | macOS 主机 |
| --- | --- | --- |
| Node.js | 20 或 22（`node -v` 能跑） | 20 或 22 |
| Git | 需要 | 需要 |
| 其他 | 建议 agent 以管理员权限运行（NSIS 打包会创建符号链接） | 命令行工具即可，无需完整 Xcode |

### Step 4　给主机配 SSH Key（否则拉不到代码）

`shell@agent` 有个「**是否克隆代码**」开关，默认是关的。打开它之前，主机必须能免密拉仓库：

1. 在主机上生成 key：`ssh-keygen -t ed25519 -C "gitee-go-win"`（mac 同理）
2. 把 `~/.ssh/id_ed25519.pub` 内容加到仓库「设置 → 部署公钥管理」
3. 在主机上 `ssh -T git@gitee.com` 验证能连通

### Step 5　新建流水线

DevOps → Gitee Go → 新建流水线 → 选「代码视图」，它会读取仓库里的 `.workflow/cpilot-ci.yml`。

保存后进**可视化模式**，把两个任务各确认一遍（YAML 里没写、但必须开的项）：

- 任务类型：主机执行（Shell 脚本执行）
- 执行主机组：Windows 任务选 `win-builder`，macOS 任务选 `mac-builder`
- 脚本类型：Windows 选 **Bat**，macOS 选 **Shell**
- 是否克隆代码：**打开**
- 暂存构建物：确认路径是 `./release`

在可视化里改一次再保存，Gitee 会把缺的字段回写到 YAML 里，这样就不用猜字段名。

### Step 6　触发规则

流水线设置 → 触发规则 → 代码提交触发 → **分支推送**，分支精确匹配 `main`。

PR 合入 main 会产生一次 push 事件，所以「合并即出包」不需要额外配 PR 触发（PR 触发是发起/更新 PR 时跑，不是合入时）。

## 4. 产物在哪

- 构建详情 → **构建产物** 页签（yml 里 `artifacts` 声明的 `./release`）
- 或者用「上传制品」插件推到「制品库」，长期保留

产物命名：

```
CPilot-Setup-0.1.0-dev.202611250147.abcec51-x64.exe
CPilot-0.1.0-dev.202611250147.abcec51-arm64.dmg
CPilot-0.1.0-dev.202611250147.abcec51-x64.dmg
```

版本号规则：`<package.json 基础版本>-dev.<提交时间 UTC>-<短哈希>`，只读 git 元数据，两次主机算出来一致，出问题能直接定位提交。

## 5. 未签名包的安装提示（提前告知使用者）

**macOS**：首次打开被 Gatekeeper 拦 → 右键「打开」→「仍要打开」，或终端 `sudo xattr -cr /Applications/CPilot.app`。

**Windows**：SmartScreen 提示 → 「更多信息」→「仍要运行」。

后续要对外分发，再按顺序补：Windows 代码签名证书 → Apple Developer ID + 公证。只需在 `electron-builder.yml` 填证书、在流水线配私密变量，流水线结构不用改。

## 6. 两个必须知道的运维点

**① 主机必须常开在线。** 自建节点离线的流水线会一直排队或直接失败，没有托管 runner 兜底。两台机器（尤其 Mac）要一直开机联网。

**② 首次跑先看日志确认工作目录。** `shell@agent` 的工作目录由插件决定，先跑一次看日志里的 `cd` / `dir` 输出是否为仓库根。如果不对，在脚本开头加 `cd /d <克隆路径>`（Windows）或 `cd <路径>`（macOS）。

## 7. 如果不想养两台常开的主机

把仓库镜像到 GitHub，用 GitHub Actions 的 `windows-latest` + `macos-latest` 托管 runner 出包——双平台矩阵、产物归档、Release 发布全是现成的，不用买机器、不用配 SSH Key、不用管在线状态。Gitee 继续做主仓，镜像自动同步即可。

代价是要引入 GitHub（网络、账号）。如果走这条路，`.github/workflows/release.yml` 我可以直接补一份，`electron-builder.yml` 和版本脚本完全复用。

## 8. 常见问题

**stage 卡住不开始** → 主机离线，或主机组没关联到本仓库。

**克隆代码失败 / 提示权限不足** → 主机的 SSH 公钥没加到部署公钥，或 agent 运行用户的 `~/.ssh` 不是配置 key 的那个。

**Windows 报 `Cannot create symbolic link`** → agent 需要管理员权限，或给账号开「创建符号链接」策略。

**Electron 下载超时** → 确认主机能访问 `https://npmmirror.com`；yml 的 `variables` 里已设 `ELECTRON_MIRROR` 和 `ELECTRON_BUILDER_BINARIES_MIRROR`。

**dmg 报 `hdiutil: command not found`** → macOS 任务跑到了 Linux 主机上，检查该任务的执行主机组是否选错。
