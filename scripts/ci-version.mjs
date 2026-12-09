#!/usr/bin/env node
/**
 * 版本号处理：两种模式
 *
 * 1) 默认（快照）：把 version 改成
 *      <基础版本>-dev.<提交时间 UTC yyyyMMddHHmm>.<git 短哈希>
 *    例：0.1.0 -> 0.1.0-dev.202611250230.gabc1234
 *    只依赖 git 元数据，不依赖当前时间，因此 Windows 节点和 macOS 节点
 *    算出来的版本号完全相同，产物命名可对齐。
 *
 * 2) 正式版：`--release`（沿用 package.json 里手写的版本）
 *    或 `--set 0.1.1`（直接改成一个正式版本号）。
 *    正式版不追加快照后缀，安装包就是 CPilot-Setup-0.1.1-x64.exe。
 *
 * 用法：
 *   node scripts/ci-version.mjs              # 快照
 *   node scripts/ci-version.mjs --release    # 用 package.json 里的正式版本出包
 *   node scripts/ci-version.mjs --set 0.1.1  # 改成 0.1.1 并出包
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkgPath = join(root, 'package.json')

const argv = process.argv.slice(2)
const setIndex = argv.indexOf('--set')
const explicit = setIndex >= 0 ? argv[setIndex + 1] : undefined
const release = argv.includes('--release') || Boolean(explicit)

const git = (args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

const lockPath = join(root, 'package-lock.json')
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))

function writeVersion(version) {
  pkg.version = version
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)

  // package-lock 里也记着根包版本（顶层 version 与 packages[""]），
  // 不同步会留下「两个文件各说一个版本」的漂移，出包后很难判断哪个是真的
  try {
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    let changed = false
    if (lock.version !== version) {
      lock.version = version
      changed = true
    }
    if (lock.packages?.[''] && lock.packages[''].version !== version) {
      lock.packages[''].version = version
      changed = true
    }
    if (changed) writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)
  } catch {
    // 没有 lockfile（例如只带了源码包）时跳过，不影响出包
  }

  // 供流水线归档，出包后一眼能看出这批安装包对应哪个版本
  const releaseDir = join(root, 'release')
  mkdirSync(releaseDir, { recursive: true })
  writeFileSync(join(releaseDir, 'version.txt'), `${version}\n`)
}

function fail(message) {
  console.error(`ci-version: ${message}`)
  process.exit(1)
}

if (explicit) {
  // 正式版本号只允许 x.y.z（可带 -rc.1 这类预发布），不接受 dev 快照后缀
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(explicit)) {
    fail(`--set 只接受 1.2.3 形式的版本号，收到 "${explicit}"`)
  }
  writeVersion(explicit)
  console.log(`ci-version: ${explicit}（正式版）`)
} else if (release) {
  if (pkg.version.includes('-dev.')) {
    fail(
      `package.json 当前是快照版本 ${pkg.version}。出正式版请先把 version 改成 0.1.0 这种形式，` +
        `或用 --set 0.1.1 指定。`
    )
  }
  writeVersion(pkg.version)
  console.log(`ci-version: ${pkg.version}（正式版，未追加快照后缀）`)
} else {
  let sha = 'nogit'
  let stamp

  try {
    sha = git(['rev-parse', '--short=7', 'HEAD'])
    const epoch = Number(git(['log', '-1', '--pretty=%ct'])) * 1000
    stamp = new Date(epoch).toISOString().replace(/[-:TZ.]/g, '').slice(0, 12)
  } catch {
    // 非 git 环境（比如本地解压的源码包）时退化为当前 UTC 时间
    stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12)
  }

  const base = String(pkg.version).split('-')[0]
  const version = `${base}-dev.${stamp}.${sha}`
  writeVersion(version)
  console.log(`ci-version: ${version}`)
}
