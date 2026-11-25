# 合并到 main 自动出 Windows / macOS 安装包（Gitee Go）

> 落地方式：Gitee Go 流水线（`.workflow/cpilot-ci.yml`）+ 自定义主机组。
> 触发：push 到 `main`（合并请求合入 main 就是一次 push）。

## 0. 当前状态（2026-11-25）

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| Windows | **可跑通**，待接主机 | 用开发机即可，走「自主导入」主机组 |
| macOS | **缺硬件，暂缓** | 没有 Mac 打不出 dmg；`build_mac` 阶段已整段注释，不影响 main 出 Windows 包 |

拿到 Mac（或云 Mac）后，把 `.workflow/cpilot-ci.yml` 底部注释掉的 `build_mac` 阶段取消注释即可恢复双端出包。

## 0.1 YAML 结构必须是这个形状

Gitee Go 的 `stages` 元素里，`stage` 只是个空键，`name` / `steps` 要**和它同列**：

```yaml
stages:
  - stage: ''        # 空值占位
    name: build_win  # 与 stage 同列
    steps:           # 与 stage 同列
      - step: shell@agent
        name: win_package
        hostGroupID: win-builder
        script: |
          ...
```

写成 `- stage:` 再往下缩进 `name`/`steps`，平台会报：

```
[配置结构错误] 位置: stages[0].steps - stages[0] 的 steps 配置缺失或格式错误
```


## 1. 两条硬约束

**① 构建平台的限制**

| 目标平台 | 产物 | 必须在哪种机器上构建 | 原因 |
| --- | --- | --- | --- |
| Windows | `.exe`（NSIS 安装器） | Windows | NSIS 打包、exe 资源写入依赖 Windows 工具链 |
| macOS | `.dmg` | macOS | 依赖系统自带 `hdiutil`、`codesign`，Linux/Windows 都没有 |

Gitee 托管节点是 Linux，出不了安装包，所以要走**主机组**（自建构建节点）。

**② 主机组类型决定了能加什么机器**

| 新建类型 | 能加的主机 | 适用 |
| --- | --- | --- |
| 局域网导入 | **只有 Linux**（按钮显示「+ 添加 Linux 主机」） | 内网 Linux 机器，经代理主机出公网 |
| **自主导入** | **Linux / Windows / macOS**（命令逐台添加） | Windows、Mac 构建机走这个 |

> 常见踩坑：把 Windows/Mac 机器接进「局域网导入」的组是接不进去的，那个组只能加 Linux。

## 2. 仓库里已经改好的东西

| 文件 | 作用 |
| --- | --- |
| `.workflow/cpilot-ci.yml` | 两个 stage：`build_win` 自动跑，`build_mac` 手动跑；都用 `shell@agent`（主机执行插件） |
| `scripts/ci-version.mjs` | 快照版本号打戳，只读 git 元数据，多机结果一致 |
| `package.json` | `ci:version`、`dist:win:ci`、`dist:mac:ci`（带 `--publish never`），补了 `author` |
| `electron-builder.yml` | Windows 产物名去空格；mac 显式 `identity: null` + `notarize: false` |

## 3. 接 Windows 构建机（开发机）

### Step 1　整理主机组

现在 `win-builder` 是「局域网导入」类型，里面是 Linux 主机 `S50-CS`，加不了 Windows。二选一：

- 把该组**改名**为 `linux-builder`（留着以后跑 `npm run build` 做快速检查）
- 或者直接删掉重建

然后新建组：标识 `win-builder`，类型选 **自主导入**，授权仓库选 `callfans/cpilot`。

### Step 2　把开发机接进去

组内点「添加主机」，复制页面给的命令，在**开发机的 PowerShell（管理员）**里执行。

出网判断：这台机器已经能 `git push` 到 `gitee.com`，说明 HTTPS 出网正常，`server-agent.gitee.com` 通常也能连。若心跳不上来，先测 `curl https://server-agent.gitee.com`。

### Step 3　配 SSH 部署公钥

流水线的「是否克隆代码」需要主机能免密拉仓库：

1. PowerShell 执行 `ssh-keygen -t ed25519 -C "gitee-go-win"`（一路回车）
2. 复制 `C:\Users\<你>\.ssh\id_ed25519.pub` 内容
3. Gitee 仓库 → 设置 → 部署公钥管理 → 添加，勾选「启用」
4. 验证：`ssh -T git@gitee.com` 有成功提示即可

### Step 4　新建流水线

DevOps → Gitee Go → 新建流水线 → 代码视图（读取 `.workflow/cpilot-ci.yml`）。

保存后进**可视化模式**，确认 Windows 任务这几项（YAML 里没写但必须开）：

- 任务类型：主机执行（Shell 脚本执行）
- 执行主机组：`win-builder`
- 脚本类型：**Bat**
- 是否克隆代码：**打开**
- 暂存构建物：路径 `./release`

在可视化里改一次再保存，Gitee 会把缺的字段回写进 YAML，省得猜字段名。

### Step 5　触发

流水线设置 → 触发规则 → 代码提交触发 → **分支推送**，精确匹配 `main`。

PR 合入 main 会产生一次 push，所以不需要额外配「代码评审」触发（那是发起/更新 PR 时跑）。

首次跑先看日志确认 `dir` 输出的工作目录是不是仓库根；如果不是，在脚本开头加 `cd /d <克隆路径>`。

## 4. 产物

构建详情 → **构建产物** 页签，文件名形如：

```
CPilot-Setup-0.1.0-dev.202611250147.abcec51-x64.exe
```

版本号规则：`<package.json 基础版本>-dev.<提交时间 UTC>-<短哈希>`，只读 git 元数据，出问题能直接定位提交。

## 5. macOS 包怎么办（无 Mac 时的三条路）

| 方案 | 成本 | 说明 |
| --- | --- | --- |
| **租云 Mac** | 按量计费 | 腾讯云/阿里云有 macOS 实例（需 Apple 硬件授权，实名）。出包时开机，接入 `mac-builder` 组，用完关机 |
| **借一台 Mac** | 最低 | 装 agent、配 SSH 公钥，出完包关掉。适合偶尔发版 |
| **等能访问 GitHub** | 免费（public 仓库不限） | 镜像到 GitHub 用 `macos-latest` 托管 runner，是最省事的长期方案 |

在这之前，mac 包只能本地无解——不是配置问题，是硬件问题。

## 6. 未签名包的安装提示

**macOS**：首次打开被 Gatekeeper 拦 → 右键「打开」→「仍要打开」，或 `sudo xattr -cr /Applications/CPilot.app`。

**Windows**：SmartScreen → 「更多信息」→「仍要运行」。

后续要对外分发再补签名：Windows 代码签名证书、Apple Developer ID + 公证。只需在 `electron-builder.yml` 填证书、流水线配私密变量，结构不用改。

## 7. 常见问题

**主机一直离线 / 心跳不上来** → 机器不能访问 `server-agent.gitee.com`，检查出网或代理；局域网内网机器走「局域网导入」+ 代理主机。

**「添加主机」只有 Linux 选项** → 组类型选错了，重建为「自主导入」。

**克隆代码失败** → 主机的 SSH 公钥没加到部署公钥，或 agent 运行用户的 `~/.ssh` 与生成 key 的用户不一致。

**Windows 报 `Cannot create symbolic link`** → agent 需管理员权限，或给账号开「创建符号链接」策略。

**Electron 下载超时** → yml 的 `variables` 已设 `ELECTRON_MIRROR`；确认机器能访问 `https://npmmirror.com`。

**流水线卡在「待执行」** → `build_mac` 是手动触发，属正常；或 Windows 主机离线。
