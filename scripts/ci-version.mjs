#!/usr/bin/env node
/**
 * CI 快照版本号打戳
 *
 * 把 package.json 的 version 改成：
 *   <基础版本>-dev.<提交时间 UTC yyyyMMddHHmm>.<git 短哈希>
 * 例：0.1.0 -> 0.1.0-dev.202611250230.gabc1234
 *
 * 只依赖 git 元数据，不依赖当前时间，因此 Windows 节点和 macOS 节点
 * 算出来的版本号完全相同，产物命名可对齐。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkgPath = join(root, 'package.json')

const git = (args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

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

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
const base = String(pkg.version).split('-')[0]
const version = `${base}-dev.${stamp}.${sha}`

pkg.version = version
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)

// 供流水线归档，出包后一眼能看出这批安装包对应哪个提交
const releaseDir = join(root, 'release')
mkdirSync(releaseDir, { recursive: true })
writeFileSync(join(releaseDir, 'version.txt'), `${version}\n`)

console.log(`ci-version: ${version}`)
