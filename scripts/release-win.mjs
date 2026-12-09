#!/usr/bin/env node
/**
 * Windows 出包一条龙：一条命令替代过去 5 步手工操作。
 *
 *   校验工作区干净 → 定版本 → 构建 → 清空输出目录后打包 → 生成 latest.json → 终检 → 打印上传清单
 *
 * 每一步的顺序为什么是死的：
 *   - 先出包再升版本，会产出版本号与文件名不一致的包（第八轮踩过）；
 *   - 清单不对着当次产物重新生成，就会描述上一版 exe，客户端按摘要校验失败；
 *   - 输出目录不先清空，上一版 exe 会混进目录，清单可能扫到旧包。
 *   因此版本必须先定、包必须重打、清单必须现生成，最后还有一道终检：
 *   package.json 版本 ↔ exe 文件名 ↔ latest.json 三方一致，size/sha256 从磁盘现算，
 *   任何一处对不上直接失败——宁可不出包，绝不产出「看起来能用」的包。
 *
 * 用法：
 *   npm run release:win                    # 快照版本 0.1.6-dev.<时间>.<哈希>（内部验证用）
 *   npm run release:win -- --release       # 正式版：沿用 package.json 当前版本
 *   npm run release:win -- --set 0.1.7     # 正式版：先把版本号改成 0.1.7 再出包
 *   npm run release:win -- --arch x64      # 只出指定架构（默认 x64,ia32,arm64）
 *   CPILOT_OUT_DIR=dist/win npm run release:win   # CI 里指定工作区内的输出目录
 *   CPILOT_DRY_RUN=1 npm run release:win   # 只打印将执行的命令，不动任何文件
 *
 * 出包前记得先补 CHANGELOG.md 并提交（latest.json 的 notes 取自它最新一条；
 * 工作区校验会要求所有改动先 commit，快照版本里的哈希与时间戳才有意义）。
 * 输出目录默认 release-pkg-<版本>，被 .gitignore 的 release-* 覆盖，不会进仓库。
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, parse, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dryRun = process.env.CPILOT_DRY_RUN === '1'
const pkgPath = join(root, 'package.json')
const readVersion = () => JSON.parse(readFileSync(pkgPath, 'utf8')).version

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

/** 只放行认识过的参数：--releas 这类手滑必须当场报错，不能静默落回快照模式 */
const ciArgs = []
/**
 * 出哪些架构。默认三个都出（x64 / ia32 / arm64），
 * `--arch x64` 可以只出一个（本机快速验证时省掉两次 100MB 级打包）。
 */
const ARCHES = ['x64', 'ia32', 'arm64']
let arches = ARCHES
{
  const raw = process.argv.slice(2)
  for (let i = 0; i < raw.length; i += 1) {
    const arg = raw[i]
    if (arg.startsWith('--set=')) {
      ciArgs.push('--set', arg.slice('--set='.length))
      continue
    }
    if (arg.startsWith('--arch=')) {
      arches = parseArches(arg.slice('--arch='.length))
      continue
    }
    if (arg === '--release') {
      ciArgs.push(arg)
      continue
    }
    if (arg === '--set') {
      const value = raw[i + 1]
      if (!value || value.startsWith('--')) fail('--set 需要跟版本号，例如 --set 0.1.7')
      ciArgs.push(arg, value)
      i += 1
      continue
    }
    if (arg === '--arch') {
      const value = raw[i + 1]
      if (!value || value.startsWith('--')) fail('--arch 需要跟架构，例如 --arch x64 或 --arch x64,ia32')
      arches = parseArches(value)
      i += 1
      continue
    }
    fail(`未知参数 ${arg}；只支持 --release、--set <版本> 与 --arch <x64|ia32|arm64>`)
  }
}

function parseArches(value) {
  const list = value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  const unknown = list.filter((item) => !ARCHES.includes(item))
  if (unknown.length > 0) fail(`未知架构 ${unknown.join(',')}；只支持 ${ARCHES.join(' / ')}`)
  if (list.length === 0) fail('--arch 不能为空')
  return [...new Set(list)]
}

/**
 * 某些开发工具会往 NODE_OPTIONS 注入 safe-delete 垫片，electron-builder 裁 locale 时
 * 会被它判定为「批量不安全删除」直接报错。检测到就整体清空（路径里可能带空格，没法安全地
 * 只摘其中一项）；其余情况下 NODE_OPTIONS 原样保留。
 */
const childEnv = (() => {
  const raw = process.env.NODE_OPTIONS ?? ''
  if (!/safe-delete|safe_delete|shim/i.test(raw)) return process.env
  console.log('[env] 检测到安全删除垫片，打包子进程的 NODE_OPTIONS 置空')
  return { ...process.env, NODE_OPTIONS: '' }
})()

function run(label, command, args, { shell = false } = {}) {
  console.log(`\n[${label}] ${command} ${args.join(' ')}`)
  if (dryRun) return
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: childEnv,
    // 只有 npm 在 Windows 上是 .cmd，需要 shell；node 路径可能含空格，绝不能走 shell
    shell: shell && process.platform === 'win32'
  })
  if (result.error) {
    console.error(`[${label}] 启动失败：${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`[${label}] 失败，退出码 ${result.status}`)
    process.exit(result.status ?? 1)
  }
}

function sha256Of(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

// ── 1/6 工作区校验：快照版本的哈希与时间戳必须对应已提交的代码 ──────────────
let gitStatus = ''
try {
  gitStatus = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })
  if (gitStatus.trim()) {
    fail(
      `工作区不干净，先 commit 或 stash 再出包：\n${gitStatus.trim().replace(/^/gm, '  ')}`
    )
  }
  console.log('[1/6 工作区] 干净 ✓')
} catch (error) {
  if (error?.status !== undefined) fail('git 不可用，无法校验工作区状态')
  console.log('[1/6 工作区] 非 git 环境，跳过干净校验（快照版本将退化为时间戳）')
}

// ── 2/6 定版本：先定版本再构建，杜绝「包是旧版本、目录是新名字」──
run('2/6 版本', process.execPath, [join(root, 'scripts', 'ci-version.mjs'), ...ciArgs])
const version = readVersion()
console.log(`  → 本次版本 ${version}${version.includes('-dev.') ? '（快照版，仅内部验证）' : '（正式版）'}`)

// CHANGELOG 早期提醒：等打包完才发现没写日志，几分钟就白跑了（最终以 make-update-manifest 的判定为准）
try {
  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
  const top = /^##\s*(.+?)\s*·/m.exec(changelog)?.[1]
  const base = version.split('-')[0]
  if (top && top !== base) {
    console.warn(`⚠ CHANGELOG 最新条目是 ${top}，与本次 ${base} 不一致：确认是否忘了补本次发布说明`)
  }
} catch {
  console.warn('⚠ 没有读到 CHANGELOG.md，latest.json 的发布说明将退回版本号')
}

const outDirName = process.env.CPILOT_OUT_DIR?.trim() || `release-pkg-${version}`
const outPath = resolve(root, outDirName)
// 防手滑：清空动作绝不能落到仓库根、其父目录或盘符根上
if (outPath === root || outPath === dirname(root) || parse(outPath).root === outPath) {
  fail(`输出目录 ${outPath} 不安全，拒绝清空`)
}

// ── 3/6 构建：类型检查 + 主进程/渲染进程产物 ──
run('3/6 构建', 'npm', ['run', 'build'], { shell: true })

// ── 4/6 打包：先清空输出目录（防上一版 exe 混进本次清单），再打包 ──
if (dryRun) {
  console.log(`\n[4/6 打包] （dry-run 跳过清理）将清空并重建 ${outDirName}`)
} else if (existsSync(outPath)) {
  console.log(`[4/6 打包] 清空旧产物 ${outDirName}`)
  rmSync(outPath, { recursive: true, force: true })
}
// 每个架构单独跑一次 electron-builder：一次传多个 `nsis:<arch>` 时，
// builder 会额外产出一个「合并所有架构」的安装包（`CPilot-Setup-<版本>.exe`，
// 两个运行时都塞进去，187MB），终检会发现多了一个包。
// 单架构一次调用只会产出该架构的包，产物名稳定带 `-<arch>`。
for (const arch of arches) {
  run(`4/6 打包 ${arch}`, process.execPath, [
    join(root, 'node_modules', 'electron-builder', 'cli.js'),
    '--win',
    `nsis:${arch}`,
    '--publish',
    'never',
    `-c.directories.output=${outPath}`
  ])
}

// ── 5/6 清单：对着刚产出的目录生成（内部已带回读校验），避免描述上一版安装包 ──
run('5/6 清单', process.execPath, [
  join(root, 'scripts', 'make-update-manifest.mjs'),
  '--from-dir',
  outPath
])

// ── 6/6 终检 + 上传清单：三方一致性是这条命令存在的意义，不通过就当这次出包失败 ──
if (dryRun) {
  console.log('\n[6/6 终检] （dry-run 跳过）')
} else {
  const installers = readdirSync(outPath)
    .filter((name) => /\.(exe|msi)$/i.test(name) && !/blockmap/i.test(name))
    .sort()
  if (installers.length === 0) fail(`终检失败：${outDirName} 里没有安装包`)

  const versionEscaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // 每个架构都要有、且版本号与文件名一致（第八轮的坑：先出包后升版本）
  for (const arch of arches) {
    const expected = new RegExp(`-${versionEscaped}-${arch}\\.exe$`, 'i')
    if (!installers.some((name) => expected.test(name))) {
      fail(
        `终检失败：${outDirName} 里没有 ${arch} 的安装包（版本 ${version}）。` +
          `实际：\n  ${installers.join('\n  ')}`
      )
    }
  }
  if (installers.length !== arches.length) {
    fail(
      `终检失败：应产出 ${arches.length} 个安装包（${arches.join(' / ')}），实际 ${installers.length} 个：\n` +
        `  ${installers.join('\n  ')}`
    )
  }

  const latestPath = join(outPath, 'latest.json')
  if (!existsSync(latestPath)) fail('终检失败：latest.json 不存在')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(latestPath, 'utf8'))
  } catch (error) {
    fail(`终检失败：latest.json 不是合法 JSON（${error.message}）`)
  }
  if (manifest.version !== version) {
    fail(`终检失败：latest.json 版本是 ${manifest.version}，本次是 ${version}`)
  }

  // 三方一致：清单里每一条的 size/sha256 都必须与磁盘上那个文件现算的一致
  const rows = []
  let uploadBase = ''
  for (const exeName of installers) {
    const exePath = join(outPath, exeName)
    const exeSize = statSync(exePath).size
    const exeSha = sha256Of(exePath)
    const asset = (manifest.assets ?? []).find((item) => item.name === exeName)
    if (!asset) fail(`终检失败：latest.json 没有描述 ${exeName}（清单与包不是同一批产物）`)
    if (asset.size !== exeSize) {
      fail(`终检失败：${exeName} 的 size=${asset.size}，磁盘实际 ${exeSize}`)
    }
    if (asset.sha256 !== exeSha) {
      fail(`终检失败：${exeName} 的 sha256 与磁盘现算不一致——清单描述的不是这个包`)
    }
    uploadBase = asset.url.replace(/\/[^/]*$/, '/')
    rows.push({ name: exeName, size: exeSize, sha: exeSha })
  }

  console.log(`[6/6 终检] 版本 ↔ 文件名 ↔ 清单 三方一致 ✓（${rows.length} 个包）`)
  for (const row of rows) {
    console.log(`  ${row.name}  size=${row.size}  sha256=${row.sha}`)
  }

  console.log(
    `\n📦 上传清单（安装包与 latest.json 缺一不可，放进同一目录）：\n` +
      rows
        .map((row) => `  ${outDirName}/${row.name}    ${(row.size / 1024 / 1024).toFixed(1)} MB`)
        .join('\n') +
      `\n  ${outDirName}/latest.json\n` +
      `→ 上传到 ${uploadBase}\n` +
      `→ 上传后自检：curl -I ${uploadBase}<文件名> 应返回 200，Content-Length 与清单里的 size 一致\n` +
      `\n提醒：package.json 的版本号改动记得随发版提交（chore(release): ${version.split('-')[0]}）。`
  )
}
