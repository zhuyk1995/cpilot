# 版本感知与更新（update）

> 目标：用户装着的 CPilot 能自己知道「线上有更新」，并能在应用内下载安装包、拉起安装器。
> 现状：默认读 **Gitee Release**；下载与安装都在应用内完成，不做静默替换（Windows 未签名 + macOS 未签名都不适合静默）。

## 1. 整体链路

```
启动 20s / 每 6h / 托盘「检查更新」/ 设置页「检查更新」
        │
        ▼
[main/update/feed.ts]  GET Gitee /repos/{owner}/{repo}/releases/latest
        │                （或平台代理清单，见 §4）
        ▼
[shared/update.ts]     版本比较（semver + dev 快照规则）
        │
        ├─ 无更新 → 设置页显示「已是最新版本」
        └─ 有更新 → 托盘 tooltip + 渲染进程 update:available
                          │
                          ▼
            设置页「更新至 x.y.z」→ UpdateDialog
                          │  点「下载并安装」
                          ▼
[main/update/download.ts] 流式下载到 userData/updates，进度推送 update:progress
                          │  校验：字节数（+ 可选 sha256）
                          ▼
[main/update/index.ts]    Windows：spawn 安装器 → 400ms 后 app.quit()
                          macOS：打开 dmg，提示拖入「应用程序」
```

## 2. 关键文件

| 文件 | 职责 |
| --- | --- |
| `src/shared/update.ts` | 类型 + 版本解析/比较（`parseVersion` / `compareVersions` / `isNewerVersion`） |
| `src/main/update/feed.ts` | 拉最新 Release（Gitee 原始格式 / 平台清单格式）、按平台挑安装包 |
| `src/main/update/download.ts` | 流式下载、进度节流、大小与 sha256 校验、`.part` 原子改名 |
| `src/main/update/index.ts` | 编排：并发去重、60s 缓存、定时检查、启动安装器 |
| `src/renderer/src/components/settings/UpdateDialog.tsx` | 更新弹窗（版本、更新说明、进度、安装） |
| `scripts/publish-release.mjs` | 发版：建 Release + 传安装包（+ 生成代理清单） |

IPC 一览（`preload` 暴露为 `window.cpilot.update.*`）：

| 通道 | 说明 |
| --- | --- |
| `update:check` | 检查更新，参数 `force` 可绕过 60s 缓存 |
| `update:last` | 拿主进程缓存的上次结果（页面一进来就有数据） |
| `update:download` | 下载当前新版本安装包 |
| `update:install` | 拉起安装器 |
| `update:open-page` | 打开 Release 页面 |
| `update:available` / `update:progress` | 主进程 → 渲染进程的事件推送 |

## 3. 版本比较规则

本机版本来自 `app.getVersion()`，也就是 `package.json` 的 version；CI 出包时被 `scripts/ci-version.mjs` 改写成：

```
0.1.0-dev.202611260937.b75d920     ← 基础版本 + UTC 提交时间 + 短哈希
```

比较按 semver：

1. 去掉 `v` 前缀与 `+build` 元数据；
2. core 逐位比，缺位补 0（`0.1` == `0.1.0`）；
3. 带预发布标识的永远小于同 core 的正式版 → `0.1.0` > `0.1.0-dev.xxx`，所以「dev 快照 → 正式版」会被识别为升级；
4. 预发布标识按 semver：数字按数值、字符串按字典序、数字 < 字符串。同长度的 `yyyyMMddHHmm` 时间戳天然可比；
5. **任一版本号解析不出来就不提示更新**（`isNewerVersion` 直接返回 false），宁可不提示也不误导。

对应测试：`src/main/update/version.test.ts`。

## 4. 版本源配置（重要：仓库不公开）

`callfans/cpilot` 是**企业不公开**仓库，匿名请求 `releases/latest` 会拿到 `{"message":"Not Found Project"}`（已实测）。

### 4.0 两个硬约束（2026-11-27 在 Gitee 页面上实测）

| 约束 | 实测结果 | 影响 |
| --- | --- | --- |
| 附件单文件上限 | 新建发行版页面原文：「单个附件不能超过 100M，每个仓库总附件不可超过 1G」 | 当前安装包 **118.6 MiB（124,342,504 字节）**，超过上限，传不上去 |
| 仓库可见性 | 企业属性为「不公开」，仓库设置里没有公开开关 | 匿名读不到 Release，也拿不到附件直链 |

Gitee 配额（[产品定价](https://gitee.com/enterprises/price)）：免费版单文件 50MB；标准版 100MB（¥299/人/年，5 人起售）；高级版 200MB；尊享版 300MB。也就是说**想靠 Gitee 官方容量放下这个包，至少要高级版**，而公开可读还得改企业属性。

结论：**安装包不要放 Gitee Release**，Release 只当「发布记录 / 更改说明」用。

### 方案 A｜自建静态目录 + 清单（推荐，零成本）

他们已经有 `account.callfansai.com` 这台服务器，加一个静态目录即可：

```
https://account.callfansai.com/dl/cpilot/CPilot-Setup-0.1.1-x64.exe
https://account.callfansai.com/dl/cpilot/latest.json        ← 客户端拉这个
```

清单由脚本生成，不需要手写：

```bash
node scripts/make-update-manifest.mjs \
  --file release/CPilot-Setup-0.1.1-x64.exe \
  --base-url https://account.callfansai.com/dl/cpilot \
  --out dist/latest.json
```

客户端启动时：

```bash
CPILOT_UPDATE_FEED=https://account.callfansai.com/dl/cpilot/latest.json
```

nginx 片段（关键是大文件与正确的 Content-Length）：

```nginx
location /dl/cpilot/ {
    alias /var/www/dl/cpilot/;
    add_header Cache-Control "no-cache";   # latest.json 必须不缓存
    types { application/json json; }
}
```

### 方案 B｜Gitee Release（仅在满足 4.0 两个约束时可选）

仓库公开 + 包体 ≤100MB 才能用，见 §5 的 `publish-release.mjs`。目前不满足，先按方案 A 走。

### 方案 C｜直连 Gitee + 只读令牌（内部小范围）

```bash
CPILOT_UPDATE_API=https://gitee.com/api/v5
CPILOT_UPDATE_OWNER=callfans
CPILOT_UPDATE_REPO=cpilot
CPILOT_GITEE_TOKEN=xxxxxxxx
```

注意：① 令牌会被打进客户端，能被逆向出来，只适合内网/内部试用；② 附件 100MB 上限依旧生效，超限的包还是传不上 Release。

### 其它环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `CPILOT_UPDATE_API` | `https://gitee.com/api/v5` | Gitee API 前缀 |
| `CPILOT_UPDATE_OWNER` / `CPILOT_UPDATE_REPO` | `callfans` / `cpilot` | 版本库位置 |
| `CPILOT_UPDATE_FEED` | 空 | 平台清单地址，设置后**优先**且不再带令牌 |
| `CPILOT_GITEE_TOKEN` | 空 | 私有库直连时必填 |

## 5. 发版流程

```bash
# 1) 打版本号（CI 里有提交哈希，本地出包也走同一套）
npm run ci:version

# 2) 出 Windows 安装包（产物在 release/，已开 maximum 压缩 + 只留中英文 locale）
scripts\package-win.bat

# 3a) 自托管（当前推荐）：生成清单 → 把 exe + latest.json 一起扔到静态目录
node scripts/make-update-manifest.mjs ^
  --file release/CPilot-Setup-0.1.1-x64.exe ^
  --base-url https://account.callfansai.com/dl/cpilot ^
  --out dist/latest.json
# notes 默认取 CHANGELOG.md 第一条（多行原样进清单）；要临时改就加 --notes "- xx\n- yy"
# 上传 release\*.exe 和 dist\latest.json 到上面那个目录，完事

# 3b) Gitee Release（仅在仓库公开 + 包 ≤100MB 时可用）
set GITEE_TOKEN=xxxx
node scripts/publish-release.mjs --tag v0.1.1 ^
  --notes docs/release-notes/0.1.1.md ^
  --file release/CPilot-Setup-0.1.1-x64.exe
```

顺序很重要：**先让下载地址可访问，再让清单指向新版本**。清单先出去、包还没传完，用户会看到一个下不到的新版本。

## 6. 本地验证（不用真发版）

准备一份清单和假安装包：

```bash
mkdir -p /tmp/cpilot-feed && cd /tmp/cpilot-feed
# 放一个 >= 几 MB 的文件当安装包，或直接用真包
python -m http.server 8899
```

清单 `latest.json`：

```json
{ "version": "9.9.9", "notes": "本地验证", "assets": [
  { "name": "CPilot-Setup-9.9.9-x64.exe", "url": "http://127.0.0.1:8899/CPilot-Setup-9.9.9-x64.exe", "size": 12345678, "platform": "win32" }
] }
```

启动：

```bash
CPILOT_UPDATE_FEED=http://127.0.0.1:8899/latest.json npm run dev
```

预期：20 秒内托盘 tooltip 变成「可更新至 9.9.9」，设置页版本行出现红色「更新至 9.9.9」，点开能下载并拉起安装器。日志关键字：

```
[update] update check ok: current=0.1.0-dev.… latest=9.9.9 hasUpdate=true asset=…
[ipc] update:check 0.1.0-dev.… -> 9.9.9
[update] update downloaded: … sha256=…
```

## 7. 已知限制与注意点

- **不做断点续传**：中断即删 `.part` 重下。安装包通常几十 MB，重下成本可接受；要续传再引入 `Range`。
- **Gitee 不返回 sha256**：目前只校验字节数。发布说明里建议贴上前一次构建脚本打印的 sha256，方便用户人工核对。
- **Windows 无代码签名**：安装器会弹 SmartScreen「更多信息 → 仍要运行」，这是预期行为，文档要跟用户讲清楚。
- **macOS 未签名**：只能打开 dmg 让用户拖，不能自动替换；`identity: null` 决定了这一点。
- **本地版本号必须小于线上**：`ci:version` 生成的 `-dev.` 后缀小于同 core 正式版，所以「线上 0.1.0 正式版」能覆盖用户的 `0.1.0-dev.x`。
- **后台检查失败不打扰用户**：只在设置页手动检查时才显示错误文案，避免断网弹窗。
