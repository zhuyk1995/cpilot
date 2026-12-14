# 更新分发布署手册（国内 HTTPS 静态目录）

> 结论先行：Gitee Release 用不了（单附件 100M + 企业仓库不公开），安装包与清单放在
> **国内 HTTPS 静态目录** `https://share.callfansai.com/cpilot/`，客户端拉 `latest.json` 感知版本。
> 整条链路是「两个文件 + 一个 URL」，没有后端代码。
>
> **当前线上版本：0.1.10（2026-12-14）：Windows x64 / ia32 / arm64 + macOS x64 / arm64 五个资产**。
>
> 2026-11-30 已从旧源 `http://47.87.66.98:3000/release/cpilot/`（境外明文 HTTP）切换过来。
> 原因：旧源实测仅 **~6.5 KB/s**，118MB 安装包要跑数小时；新源实测 **~5 MB/s**（约 25 秒）。

```
https://share.callfansai.com/cpilot/latest.json                              ← 客户端拉这个
https://share.callfansai.com/cpilot/CPilot-Setup-<版本>-x64.exe              ← 清单里指向这个
```

客户端默认地址写在 `src/main/update/source.ts` 的 `UPDATE_FEED_URL`，同时随包带一份
`resources/update-feed.txt`（改一行即可换源，不用重新出包）。两者都指向上面这个地址。

## 0. 旧源切换说明（已上线）

| 项 | 旧 | 新 |
| --- | --- | --- |
| 协议 | 明文 HTTP | **HTTPS**（nginx，`Server: nginx`） |
| 主机 | `47.87.66.98:3000` | `share.callfansai.com` |
| 路径 | `/release/cpilot/` | `/cpilot/` |
| 实测下载 | ~6.5 KB/s（1MB 跑 15 秒未完） | ~5 MB/s（支持 `Range`，返回 206） |
| 完整性 | 靠清单 sha256（明文传输） | HTTPS 传输 + 清单 sha256 双保险 |

**自动迁移的适用范围要说清楚**：迁移逻辑在 `resolveUpdateFeed()` 里，随本版（pkg13 及以后）发布。

- 装了本版的机器：`update-feed.txt` 里即使仍写着 47 旧地址，启动时也会自动映射到国内源，
  重启即生效，无需再重装、无需手改，并写一行 `feed migrated:` 日志；
- 仍是 pkg12 及更早的机器：代码里没有迁移逻辑，**不会自动切**。两条路任选其一：
  ① 手改安装目录 `resources/update-feed.txt` 第一行（改完重启即生效，不用重装）；
  ② 安装 pkg13（本版），此后再遇到旧地址就自动迁移。

**服务端清单如果还没更新**（`assets[].url` 仍写着 47 开头）：客户端 `alignManifestAssets()`
会把下载地址改到「清单所在目录 + 同名文件」，119MB 不会再绕回慢线。此时旧清单里的
`size`/`sha256` 描述的是另一个包，会被丢弃，降级为按响应 `Content-Length` 校验长度。
**这属于过渡兜底**，务必按 §2 用一致的 `--base-url` 重新生成清单并覆盖，恢复完整 sha256 校验。

环境变量 `CPILOT_UPDATE_FEED` 是用户/运维显式指定，优先级最高且**不做自动迁移**，可用于本地联调或临时回退。

## 1. 一次性准备（已完成，留档备查）

新源目录下应有两个文件：`latest.json` 与对应版本的 `.exe`，匿名可读。实测响应头：

```
HEAD → 200, Content-Type: application/x-msdos-program, Content-Length: 124448207
        ETag / Last-Modified / Vary: Accept-Encoding
Range: bytes=0-1048575 → 206（支持断点续传）
latest.json → 200, Content-Type: application/json
```

注意点：`latest.json` 建议 `no-store`，否则客户端可能一直读到旧版本号；
`alias` 结尾必须带斜杠；目录不要开 gzip 压缩型 CDN（会改写长度导致「安装包不完整」）。

## 2. 每次发版（打包产出自带清单）

> 2026-11-30 修正：以前清单是出包之后**手工**对着某个 exe 生成的，曾出现
> 「清单描述 pkg12、实际交付 pkg13」的不一致。现在清单是打包流程的正式产物，
> 由脚本从当次输出目录扫描 exe 自动生成，不再手填路径。

```bash
# 一条命令：build → electron-builder 出包 → 依据本次 exe 生成 latest.json
npm run release:win

# 只重新生成清单（不重新打包）时用
npm run release:manifest
```

`make-update-manifest.mjs` 默认从 `electron-builder*.yml` 的 `directories.output`
读取输出目录，扫描其中的安装程序，产出两份内容完全相同的文件：

| 路径 | 用途 |
| --- | --- |
| `<输出目录>/latest.json` | **打包产出**，与 exe 同目录，可整目录上传 |
| `dist/latest.json` | 发版脚本兼容副本 |

脚本会回读自检：`size` / `sha256` 必须与磁盘上的 exe 一致，`url` 必须指向
`https://share.callfansai.com/cpilot/`；`version` 与 `package.json` 不一致时告警。

### 发布说明（更新弹窗里显示什么）

`latest.json` 的 `notes` 会原样出现在更新弹窗里（多行、保留换行）。以前这里只有一行版本号，
用户点了「下载并安装」也不知道改了什么。现在默认取仓库根目录 **`CHANGELOG.md` 的第一条**：

```bash
npm run release:manifest                       # 默认：CHANGELOG.md 第一条
node scripts/make-update-manifest.mjs --notes "- 修复 A\n- 优化 B"   # 临时覆盖（\n 换行）
node scripts/make-update-manifest.mjs --notes @build/notes.md         # 或从文件读
node scripts/make-update-manifest.mjs --notes-file build/notes.md     # 同上（旧参数）
```

- **出包前先在 `CHANGELOG.md` 顶部加一条**，格式 `## 版本 · 日期 · 标题`，正文用 `-` 列表；
  正式版的标题写面向用户的一句话（如「首个正式版」），列表控制在一屏内（8 条左右），
  更新弹窗只显示这一条；
- 脚本会校验：最新一条日期不是今天就告警；条目版本与本次版本的主线不一致也告警
  （比如忘了写日志，还在用上一版条目）；
- 同一份 `CHANGELOG.md` 会打进客户端，设置页「版本 · 更新日志」与更新后首次启动的
  「本次更新内容」读的都是它，不需要再单独维护一份发布说明。

### 上传（顺序不能改）

#### 一条命令：`npm run push:share`

```bash
WEBDAV_USER=... WEBDAV_PASS=... npm run push:share
# 或指定包（latest.json 自动排在最后）
WEBDAV_USER=... WEBDAV_PASS=... npm run push:share -- release/CPilot-Setup-0.1.11-arm64.exe
```

脚本（`scripts/push-share.mjs`）自己做这些事，不用手抄 curl：

1. 校验每个包都在 `latest.json` 里、`size` / `sha256` 与磁盘一致、`url` 指向同一 `--base-url`；
2. 先逐个 PUT 安装包，再用浏览器 UA 回读长度（HEAD 拿不到时退化为 Range），不一致立即失败、**不碰 latest.json**；
3. 最后 PUT `latest.json`，再 GET 回来核对 `version` 与各包大小；
4. `--dry-run` 只打印将上传什么；账号没有环境变量时交互式询问，密码不回显。

服务端是 nginx WebDAV（`Allow: ... PUT`，匿名 PUT 返回 401），需要账号密码：

```bash
BASE=https://share.callfansai.com/cpilot
EXE=CPilot-Setup-<版本>-x64.exe
curl -u "$WEBDAV_USER:$WEBDAV_PASS" -T "<输出目录>/$EXE" "$BASE/$EXE"
curl -sI "$BASE/$EXE" | grep -i content-length   # 必须等于清单里的 size
curl -u "$WEBDAV_USER:$WEBDAV_PASS" -T "<输出目录>/latest.json" "$BASE/latest.json"
```

1. **先传 exe，再传 latest.json**（反过来会让用户在几分钟内读到指向尚未上传文件的清单）；
2. 覆盖式上传、**文件名保持不变**——`alignAssetUrl()` 从旧源 url 取文件名归一化，
   改文件名会让存量 47 清单的归一化落到 404；
3. 若运维有部署机 ssh 权限，也可继续用 `scripts/deploy-update.sh`（scp + 长度校验 +
   最后传清单），`--base-url` 必须是实际存放安装包的地址；
4. 灰度：`SKIP_MANIFEST=1` 先只传包，确认后再单独传清单。

### ⚠ 匿名校验必须带 User-Agent（2026-12-14 实测）

这台 HFS 会对**部分 User-Agent 直接回 401**，与文件权限无关：

| UA | 匿名 GET |
| --- | --- |
| `curl/8.23.0`（本机 curl 的默认 UA） | **401** |
| `curl/8.22.0` / `curl/8.23` / `Wget/1.21` | 200 |
| 不带 UA | 200 |
| `node`（客户端 Node `fetch` 的实际 UA） | 200 |
| Chromium/Electron UA | 200 |

所以**匿名校验一律显式给 UA**，否则会把「UA 被拦」误判成「文件没权限/没传上去」：

```bash
curl -s -A 'Mozilla/5.0' -I "$BASE/CPilot-Setup-0.1.9-x64.exe"   # 期望 200 + 正确 Content-Length
```

客户端不受影响（走 Node `fetch`，UA 为 `node`，实测清单与 105MB 包都能匿名取回）。

### 已发布记录

| 版本 | 服务器上的资产 | 备注 |
| --- | --- | --- |
| 0.1.10（2026-12-14） | 五个资产：`CPilot-Setup-0.1.10-{x64,ia32,arm64}.exe`、`CPilot-0.1.10-{x64,arm64}.dmg` + `latest.json` | 全部取自 CI 产物，sha256 与 GitHub Release 清单一致；`release/archive/latest-0.1.9.json` 是回滚清单 |
| 0.1.9（2026-12-14） | `CPilot-Setup-0.1.9-x64.exe`、`CPilot-0.1.9-x64.dmg`、`CPilot-0.1.9-arm64.dmg` + `latest.json` | 已被 0.1.10 覆盖 |

**macOS 的 dmg 在 Windows 上构建不出来**，来源是 GitHub Actions（`.github/workflows/release.yml`
的 `mac` 作业，push `v*` tag 触发）。取回流程：用 `ghfast.top` 代理下 dmg → 与 CI 产出清单里的
`sha256` 逐字节核对 → 上传到 share → 重新生成清单。**不要**把 GitHub 那份 `latest.json` 直接传上去，
它的 `url` 指向 `github.com`，而 `alignAssetUrl()` 只改写 47 旧源，国内客户端会卡在连不上的 GitHub。

**一次发版只用一个来源**：0.1.10 起直接采用 CI 的五个产物（下载后逐个核对 GitHub 清单的
sha256 再上传），线上包与 GitHub Release 完全同一份字节，不存在「同版本两套代码」。
不要去混合两种来源——本地重打的 exe 与 CI 的 exe 即使同 commit 也不同 sha256
（NSIS 嵌入构建时间，实测差 45 字节），混用会让已下载的包撞上「安装包不完整」。

只发 win32 时，ia32 / arm64 机器**不会**被提示更新（`pickAsset()` 找不到匹配架构的包就返回
`undefined`，`hasUpdate=false`），而不是给它们一个跑不起来的包——这是刻意的。

## 3. 上线前本地验证（不碰服务器）

```bash
# 终端 A：把 dist 目录当静态服务器（json 不缓存、HEAD 返回准确长度）
node scripts/serve-dl.mjs --dir dist --port 8899

# 终端 B：以本地清单启动应用
CPILOT_UPDATE_FEED=http://127.0.0.1:8899/latest.json npm run dev
```

预期 20 秒内托盘 tooltip 变成「可更新至 x.y.z」，设置页版本行出现红色「更新至 x.y.z」，点开能下载、能拉起安装器。

真实网络冒烟（验证旧源清单自动归一化）：

```bash
node --experimental-strip-types --input-type=module -e "
import { fetchLatestRelease } from './src/main/update/feed.ts'
const r = await fetchLatestRelease({ apiBase:'https://gitee.com/api/v5', owner:'x', repo:'y',
  manifestUrl:'https://share.callfansai.com/cpilot/latest.json' })
console.log(r.release?.assets[0].url)
"
```

日志关键字（`userData/logs/app-*.log`）：

```
[update] update check ok: current=0.1.0-dev.… latest=… hasUpdate=true asset=…
[update] update downloaded: … sha256=…
[ipc] update:check 0.1.0-dev.… -> …
```

## 4. 回滚

把上一版 `latest.json` 传回去即可（清单是唯一开关）。注意**版本号必须真的大于用户当前版本**才会提示，所以回滚一般意味着「发一个更高版本号的旧代码包」，而不是把版本号改小。

想临时换源：改安装目录 `resources/update-feed.txt` 里那一行 URL，或设 `CPILOT_UPDATE_FEED`，重启生效。

## 5. 排错

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 设置页提示「更新清单不存在」 | 路径/文件名不一致 | `curl -I` 直接打清单地址 |
| 提示「更新信息格式不正确」 | 返回了 HTML（404 页面 / 登录页） | 看 `Content-Type` 是否 `application/json` |
| 下载到 100% 后报「安装包不完整」 | 被 CDN 或 gzip 改写长度 | 该目录关 gzip，别走压缩型 CDN |
| 一直提示同一个版本 | `latest.json` 被缓存 | 确认 `no-store`，必要时清 CDN |
| 下载地址又变回 47 开头 | 服务端清单没按 §2 重新生成 | 用一致 `--base-url` 覆盖清单；客户端兜底仍会拉回国内源 |
| 检查更新报 network | 客户端没网/公司网络拦截 | 设置页手动重试，看日志 code |
| 手工 `curl -I` 报 401，客户端却正常 | 该 UA 被 HFS 拦（见 §2 的 UA 表） | 校验时加 `-A 'Mozilla/5.0'`，别据此判断文件权限 |

## 6. 安全

- 目录只放安装包和 `latest.json`，**不要**放令牌、日志、源码包；
- 目录列表可关闭（`autoindex off`），别让人遍历；
- 清单里只出现版本号、说明、下载地址，没有内部信息；
- 全链路 HTTPS；清单 sha256 仍保留，跨源改写时降级为长度校验（见 §0）；
- 安装包没有代码签名，用户首次安装会看到 SmartScreen 提示，属于预期，发布说明里要写清楚。

## 7. 带宽：切源前后的实测对比（2026-11-30）

| 目标 | 实测速度（Range 1MB） | 118MB 预计耗时 |
| --- | --- | --- |
| 旧 `http://47.87.66.98:3000/...exe` | **~6.5 KB/s**（15 秒只收 97KB，超时） | 数小时，不可用 |
| 新 `https://share.callfansai.com/cpilot/...exe` | **~5 MB/s**（0.2 秒收满 1MB，206） | 约 25 秒 |
| 对照：npmmirror | 4.1 MB/s | — |

结论：瓶颈是旧服务器出口链路（明文 HTTP + 境外 IP），不是客户端。换国内 HTTPS 源后已解决，
不需要再调 HFS 限速或 ECS 带宽。

自查命令（在另一台电脑上跑，排除本机因素）：

```bash
curl -o /dev/null -m 30 -w "%{speed_download} B/s\n" -r 0-10485759 \
  https://share.callfansai.com/cpilot/CPilot-Setup-<版本>-x64.exe
```

### 客户端对慢网的处理（保留，作为兜底）

原来下载用「整包 10 分钟超时」，在 20 KB/s 下永远不可能成功。现在改成：

- **停滞超时**：连续 60 秒没有新字节才失败（慢但一直在出数据就一直等）；
- **连接超时**：20 秒内连不上就报「连不上下载服务器」；
- **兜底总时长**：3 小时（防止异常链路无限挂起）。

## 8. 旧源（HFS / 47.87.66.98）历史说明

以下仅为留档，**当前部署不再使用**。

旧源是 HFS 3 把磁盘目录 `/opt/hfs/release/cpilot` 通过 `http://47.87.66.98:3000/release/cpilot/`
暴露出来，匿名可读、支持 HEAD 与 Range。切换前需要放行 3000 端口、给 `latest.json` 配 `no-store`、
不要开公网上传。明文 HTTP 下清单 sha256 是唯一防篡改手段，因此 `make-update-manifest.mjs`
必须把 `--base-url` 写成实际地址。

旧源的两个已知问题：出口带宽只有几十 KB/s；且清单与安装包是两条独立明文请求。切到国内
HTTPS 后两者都消除了。`deploy/nginx-cpilot-dl.conf` 片段是当时准备给 HFS 套 HTTPS 反代用的，
新源已由 nginx 直接提供 HTTPS，不再需要。
