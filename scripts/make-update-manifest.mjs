#!/usr/bin/env node
/**
 * 生成桌面端更新清单（不需要 Gitee，只要把 exe 放到任意静态托管上）。
 *
 * 推荐用法：出包后直接对着输出目录跑，清单永远和当次产出的 exe 一致。
 *   node scripts/make-update-manifest.mjs --from-dir release-pkg13
 *   npm run release:manifest
 *
 * 也可以显式指定文件：
 *   node scripts/make-update-manifest.mjs \
 *     --file release/CPilot-Setup-0.1.0-dev.202611260937.b75d920-x64.exe \
 *     --base-url https://share.callfansai.com/cpilot \
 *     --out dist/latest.json
 *
 * 产出位置：
 *   1. <输出目录>/latest.json —— 与 exe 同目录，属于「打包产出」，可直接整目录上传
 *   2. dist/latest.json       —— 兼容既有发版脚本，内容与上面完全相同
 *
 * 关键约束：清单里的 size / sha256 必须描述「实际要分发的那个 exe」。
 * 以前踩过的坑：出包后没有重新生成清单，导致清单描述的是上一版包，
 * 客户端下载后按摘要校验失败（或因摘要被丢弃而降级为长度校验）。
 * 因此本脚本默认从打包输出目录扫描 exe，而不是让人手填文件路径。
 *
 * --base-url 只决定清单里的下载地址，脚本不负责上传。
 * 版本号默认取 package.json；也可 --version 覆盖。
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

/** 国内分发目录；换域名时改这一处，或用 --base-url 覆盖 */
const DEFAULT_BASE_URL = 'https://share.callfansai.com/cpilot'

function parseArgs(argv) {
  const args = { files: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    const next = () => argv[++i]
    switch (key) {
      case '--file':
        args.files.push(next())
        break
      case '--from-dir':
        args.fromDir = next()
        break
      case '--base-url':
        args.baseUrl = next()
        break
      case '--version':
        args.version = next()
        break
      case '--out':
        args.out = next()
        break
      case '--notes':
        args.notesFile = next()
        break
      case '--page-url':
        args.pageUrl = next()
        break
      case '--tag':
        args.tag = next()
        break
      default:
        if (key.startsWith('--')) throw new Error(`未知参数：${key}`)
    }
  }
  return args
}

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

function platformOf(name) {
  const lower = name.toLowerCase()
  if (lower.endsWith('.exe') || lower.endsWith('.msi')) return 'win32'
  if (lower.endsWith('.dmg') || lower.endsWith('.pkg')) return 'darwin'
  if (lower.endsWith('.appimage') || lower.endsWith('.deb')) return 'linux'
  return undefined
}

/** 没传 --from-dir 时，从打包配置里读 directories.output，保证对当前产物生效 */
function outputDirFromConfig() {
  for (const config of ['electron-builder.pkg.yml', 'electron-builder.yml']) {
    const path = resolve(config)
    if (!existsSync(path)) continue
    const match = readFileSync(path, 'utf8').match(/^\s*output:\s*(\S+)\s*$/m)
    if (match) return resolve(match[1])
  }
  return undefined
}

/** 扫描打包输出目录里的安装程序，排除 blockmap 等附属文件 */
function scanInstaller(dir) {
  if (!existsSync(dir)) fail(`输出目录不存在：${dir}`)
  const candidates = readdirSync(dir)
    .filter((name) => /\.(exe|msi|dmg|pkg|AppImage|deb)$/i.test(name))
    .filter((name) => !/blockmap/i.test(name))
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile())

  if (candidates.length === 0) fail(`在 ${dir} 里没有找到安装包，请先出包或改用 --file 指定`)
  if (candidates.length > 1) {
    fail(`在 ${dir} 里找到多个安装包，请只保留一个或用 --file 明确指定：\n  ${candidates.join('\n  ')}`)
  }
  return candidates[0]
}

const args = parseArgs(process.argv.slice(2))
const fromDir = args.fromDir ? resolve(args.fromDir) : outputDirFromConfig()

let files = args.files.map((file) => resolve(file))
if (files.length === 0) {
  if (!fromDir) fail('缺少 --from-dir 或 --file（也没能从 electron-builder*.yml 读到输出目录）')
  files = [scanInstaller(fromDir)]
}
for (const file of files) {
  if (!existsSync(file)) fail(`安装包不存在：${file}`)
}

const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
const version = (args.version ?? pkg.version).replace(/^[vV]/, '')
if (version !== pkg.version) {
  console.log(`⚠ 清单版本 ${version} 与 package.json 的 ${pkg.version} 不一致：`)
  console.log('  装到用户机器上后 app.getVersion() 仍是 package.json 的值，可能反复提示更新。')
}
const baseUrl = (args.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
const notes = args.notesFile ? readFileSync(resolve(args.notesFile), 'utf8') : `CPilot ${version}`

const assets = files.map((file) => {
  const stat = statSync(file)
  const name = basename(file)
  const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
  console.log(`${name}\n  ${(stat.size / 1024 / 1024).toFixed(1)} MB  size=${stat.size}  sha256=${sha256}`)
  return {
    name,
    url: `${baseUrl}/${encodeURIComponent(name)}`,
    size: stat.size,
    platform: platformOf(name),
    sha256
  }
})

const manifest = {
  version,
  tag: args.tag ?? `v${version}`,
  title: `CPilot ${version}`,
  notes,
  publishedAt: new Date().toISOString(),
  pageUrl: args.pageUrl ?? '',
  assets
}

const json = `${JSON.stringify(manifest, null, 2)}\n`
const primary = resolve(args.out ?? (fromDir ? join(fromDir, 'latest.json') : join('dist', 'latest.json')))
const mirror = resolve('dist', 'latest.json')

mkdirSync(dirname(primary), { recursive: true })
writeFileSync(primary, json)
if (mirror !== primary) {
  mkdirSync(dirname(mirror), { recursive: true })
  writeFileSync(mirror, json)
}

// 回读自检：清单必须真的描述了磁盘上那个文件，避免「清单和包不是同一个」再次发生
for (const target of [primary, mirror]) {
  const back = JSON.parse(readFileSync(target, 'utf8'))
  if (back.assets.length !== assets.length) fail(`回读校验失败：${target}`)
  for (let i = 0; i < assets.length; i += 1) {
    if (back.assets[i].size !== assets[i].size || back.assets[i].sha256 !== assets[i].sha256) {
      fail(`回读校验失败（size/sha256 不一致）：${target}`)
    }
    if (!back.assets[i].url.startsWith(`${baseUrl}/`)) {
      fail(`回读校验失败（下载地址不是国内源）：${target}`)
    }
  }
}

console.log(`\n→ 清单（打包产出）：${primary}`)
if (mirror !== primary) console.log(`→ 清单（发版副本）：${mirror}`)
console.log(`→ 下载地址：${assets[0].url}`)
console.log('→ 上传时务必把 latest.json 与它描述的 exe 一起放到同一目录，缺一不可。')
console.log('  校验：curl -I <asset url> 应返回 200，且 Content-Length 与 size 一致。')
