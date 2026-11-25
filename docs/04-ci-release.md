# CI 与出包方案（Gitee Go）

> 现状：**合并 main 自动做编译校验 + 本地一键出 Windows 安装包**。
> 主机自动出包（自建 Windows/Mac 主机）的配置已写好但注释保留，等主机侧稳定后再启用。

## 0. 为什么用这个组合

Gitee 的托管构建节点是 Linux，出不了 NSIS 安装器和 dmg；而自建主机组这条路在 2026-11-25 反复卡在平台侧：

```
failed to register agent: status 400
{"msg":"Agent has been deleted or duplicated, please wait","data":"REJECT"}
```

平台按网卡 MAC 去重，同一台机器重复注册后旧记录残留，导致 agent 再也注册不上，流水线报 `agents not available`。

所以拆成两段，各用最可靠的方式：

| 环节 | 做法 | 可靠性 |
| --- | --- | --- |
| 代码能不能编过 | Gitee 托管 Linux 节点跑 `npm run build`（含 typecheck） | 高，官方托管，无主机依赖 |
| Windows 安装包 | 本地双击 `scripts\package-win.bat` | 高，已验证可出包 |
| macOS 安装包 | 暂无 Mac，暂缓 | — |

## 1. 流水线（自动，编译校验）

文件：`.workflow/cpilot-ci.yml`，绑定的流水线是 `CPilot 编译校验`。

触发：push 到 `main`（PR 合入 main 会产生一次 push）。

流程：

```yaml
stages:
  - stage: ''
    name: check
    displayName: 编译校验
    steps:
      - step: build@nodejs
        nodeVersion: 22
        commands:
          - set -e
          - npm ci
          - npm run build
        caches: [~/.npm]
        artifacts:
          - name: BUILD_ARTIFACT
            path: [./out]
```

`npm run build` = `tsc --noEmit`（node + web 两套 tsconfig）+ `electron-vite build`，所以**类型错误和打包失败都会拦住**，这是合并前的质量门。

产物：构建详情 → 构建产物页签可下载 `out/`。

## 2. Windows 安装包（本地，一键）

双击 `scripts\package-win.bat`（或命令行 `npm run dist:win`），它会：

```
[1/4] npm ci
[2/4] npm run ci:version     # 版本号 -> 0.1.0-dev.<提交时间>.<短哈希>
[3/4] npm run build
[4/4] npm run dist:win:ci    # electron-builder --win --publish never
```

完成后自动打开 `release\`，产物形如：

```
CPilot-Setup-0.1.0-dev.202611251147.abcec51-x64.exe
```

首次运行会被 SmartScreen 拦（未签名）：点「更多信息」→「仍要运行」。

## 3. macOS 安装包

必须有 Mac。三条路：

| 方案 | 说明 |
| --- | --- |
| 借一台 Mac | 最省钱，装好环境跑 `npm run dist:mac` 即可 |
| 租云 Mac | 腾讯云/阿里云 macOS 实例，按量计费 |
| 等能访问 GitHub | `macos-latest` 托管 runner 免费出 dmg |

dmg 未签名时，首次打开需右键「打开」→「仍要打开」，或 `sudo xattr -cr /Applications/CPilot.app`。

## 4. 想恢复「合并即出安装包」时

`.workflow/cpilot-ci.yml` 底部已备好完整配置（Windows + macOS 两个 `shell@agent` 阶段），只要：

1. 主机管理里 agent 能稳定在线（见下面的坑）
2. 去掉对应行行首的 `#`
3. 确认 `hostGroupID` 与主机组标识一致

### 主机侧的三个坑（都是踩过的）

**① 一台机器只点一次「添加主机」**
每点一次生成一个 token，重复注册会撞 MAC 去重，之后长期 `REJECT`。撞上了只能等平台释放（十几分钟起），或让平台侧清理残留记录。

**② YAML 的 stages 层级**

```yaml
stages:
  - stage: ''        # 空值占位
    name: build_win  # 与 stage 同列
    steps:           # 与 stage 同列
```

写成 `- stage:` 再缩进 `name`/`steps`，平台会报「stages[0].steps 配置缺失」。

**③ 主机组类型决定能加什么机器**

| 类型 | 能加的主机 |
| --- | --- |
| 局域网导入 | 只有 Linux |
| 自主导入 | Linux / Windows / macOS |

## 5. 版本号规则

```
<package.json 基础版本>-dev.<提交时间 UTC yyyyMMddHHmm>.<短哈希>
0.1.0  →  0.1.0-dev.202611251147.abcec51
```

`scripts/ci-version.mjs` 只读 git 元数据，不依赖构建时间，所以同一提交重复构建版本号不变，多机构建结果也一致。正式发版时把 `package.json` 改成 `0.1.1` 并打 `v0.1.1` tag。

## 6. 已废弃 / 已清理

- `Jenkinsfile`：最早按 CODING 写的，平台不对，已删除
- `.workflow/流水线-2026*.yml`：平台新建流水线时自动生成的副本，内容重复且容易改错文件，已删除，只保留 `cpilot-ci.yml`
