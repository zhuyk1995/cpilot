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
 *
 * 发布说明（notes）的来源，按优先级：
 *   1. --notes <文本>          直接给多行文本（命令行里可用 \n 换行，或用 @文件 读文件）
 *   2. --notes-file <路径>     读文件（旧参数，继续支持）
 *   3. CHANGELOG.md            默认：取第一条（最新一次发布）的正文
 * 三者都没有时退回「CPilot <版本>」，并打印警告——更新弹窗里就没内容可看了。
 *
 * 不管来源如何，进 latest.json 之前都会过一遍 condense()：最多 3 条、单行超长自动截断。
 * 更新弹窗只有那么点高度，把整段 CHANGELOG 原样塞进去，用户看到的就是一坨文字。
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

// 动态载入 .ts 解析器时，Node 会警告「本包未声明 type: module」；与发版无关，过滤掉免得干扰输出
process.removeAllListeners('warning')
process.on('warning', (warning) => {
  if (warning.code === 'MODULE_TYPELESS_PACKAGE_JSON') return
  console.warn(warning.message)
})

/** 国内分发目录；换域名时改这一处，或用 --base-url 覆盖 */
const DEFAULT_BASE_URL = 'https://share.callfansai.com/cpilot'
/** 发布说明的唯一来源，与 App 内「更新日志」读的是同一个文件 */
const CHANGELOG_FILE = 'CHANGELOG.md'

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
        args.notes = next()
        break
      case '--notes-file':
        args.notesFile = next()
        break
      case '--notes-out':
        args.notesOut = next()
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
  for (const config of ['electron-builder.yml']) {
    const path = resolve(config)
    if (!existsSync(path)) continue
    const match = readFileSync(path, 'utf8').match(/^\s*output:\s*(\S+)\s*$/m)
    if (match) return resolve(match[1])
  }
  return undefined
}

/**
 * 扫描打包输出目录里的安装程序，排除 blockmap 等附属文件。
 *
 * 一个目录里可能有多个包：Windows 现在同时出 x64 / ia32 / arm64 三个 exe，
 * macOS 出 x64 / arm64 两个 dmg。所以这里返回全部候选，而不是「多于一个就报错」——
 * 那份限制是单架构时代的产物，留着会让多架构出包永远生成不了清单。
 */
function scanInstallers(dir) {
  if (!existsSync(dir)) fail(`输出目录不存在：${dir}`)
  const candidates = readdirSync(dir)
    .filter((name) => /\.(exe|msi|dmg|pkg|AppImage|deb)$/i.test(name))
    .filter((name) => !/blockmap/i.test(name))
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile())
    .sort()

  if (candidates.length === 0) fail(`在 ${dir} 里没有找到安装包，请先出包或改用 --file 指定`)
  return candidates
}

/**
 * 从 CHANGELOG.md 取本次版本的说明。
 * 直接复用 App 里的解析器（src/shared/changelog.ts），保证「弹窗里看到的」和「应用内更新日志」永远一致。
 */
/**
 * 更新弹窗里的说明只留要点：最多 3 条，单条超过 90 字截断。
 * 完整内容仍在应用内「设置 → 版本 → 更新日志」里，弹窗不必重复。
 */
const NOTES_MAX_LINES = 3
const NOTES_MAX_CHARS = 90

function condense(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const kept = lines.slice(0, NOTES_MAX_LINES).map((line) =>
    line.length > NOTES_MAX_CHARS ? `${line.slice(0, NOTES_MAX_CHARS).trimEnd()}…` : line
  )
  const rest = lines.length - kept.length
  if (rest > 0) kept.push(`…等 ${rest} 项，详见应用内「更新日志」`)
  return kept.join('\n')
}

async function notesFromChangelog(version) {
  const path = resolve(CHANGELOG_FILE)
  if (!existsSync(path)) {
    console.warn(`⚠ 没有找到 ${CHANGELOG_FILE}，清单里将只写版本号`)
    return undefined
  }

  let parser
  try {
    parser = await import('../src/shared/changelog.ts')
  } catch (error) {
    console.warn(`⚠ 无法加载更新日志解析器（需要 Node ≥ 22.18）：${error.message}`)
    return undefined
  }

  const entries = parser.parseChangelog(readFileSync(path, 'utf8'))
  if (entries.length === 0) {
    console.warn(`⚠ ${CHANGELOG_FILE} 里没有可识别的条目（格式：## 版本 · 日期 · 标题）`)
    return undefined
  }

  const entry = parser.findEntryForVersion(entries, version) ?? entries[0]
  if (parser.baseVersion(entry.version) !== parser.baseVersion(version)) {
    console.warn(`⚠ 最新一条更新日志是 ${entry.version}，与本次 ${version} 不一致：确认是否忘了写日志`)
  }
  const today = new Date().toISOString().slice(0, 10)
  if (entry.date && entry.date !== today) {
    console.warn(`⚠ 最新一条更新日志的日期是 ${entry.date}（今天 ${today}）：确认是否还没补本次条目`)
  }

  console.log(`→ 发布说明取自 ${CHANGELOG_FILE}：${entry.version}${entry.title ? ` · ${entry.title}` : ''}`)
  return entry.notes.trim() || undefined
}

function readNotesFile(path) {
  const file = resolve(path)
  if (!existsSync(file)) fail(`发布说明文件不存在：${file}`)
  return readFileSync(file, 'utf8').trim()
}

/**
 * --notes 文本 / @文件 / --notes-file 文件 / CHANGELOG.md，按优先级取。
 * 返回两版：condensed 给应用内更新弹窗（最多 3 条、单条 90 字），
 * full 给 GitHub Release 正文（用户点进来看的是完整说明，不该被截断）。
 */
async function resolveNotes(options, version) {
  const raw = (await pickNotes(options, version)) ?? ''
  return { full: raw.trim(), condensed: raw ? condense(raw) : raw }
}

async function pickNotes(options, version) {
  if (options.notesFile) return readNotesFile(options.notesFile)
  if (options.notes) {
    if (options.notes.startsWith('@')) return readNotesFile(options.notes.slice(1))
    // 兼容旧用法：--notes 后面跟的是个已存在的文件
    if (existsSync(resolve(options.notes))) return readNotesFile(options.notes)
    return options.notes.replace(/\\n/g, '\n').trim()
  }

  const fromChangelog = await notesFromChangelog(version)
  if (fromChangelog) return fromChangelog
  console.warn('⚠ 没有可用的发布说明，已退回版本号；建议在 CHANGELOG.md 里补一条本次改动')
  return `CPilot ${version}`
}

const args = parseArgs(process.argv.slice(2))
const fromDir = args.fromDir ? resolve(args.fromDir) : outputDirFromConfig()
let files = args.files.map((file) => resolve(file))
if (files.length === 0) {
  if (!fromDir) fail('缺少 --from-dir 或 --file（也没能从 electron-builder*.yml 读到输出目录）')
  files = scanInstallers(fromDir)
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
const { full: fullNotes, condensed: notes } = await resolveNotes(args, version)
if (notes.split('\n').filter((line) => line.trim()).length < 2) {
  console.warn('⚠ 发布说明只有一行：更新弹窗里用户仍然看不出改了什么，建议至少列 2-3 条')
}

// GitHub Release 正文用完整说明；不传 --notes-out 就跳过（旧调用方式不受影响）
if (args.notesOut) {
  const target = resolve(args.notesOut)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${fullNotes || `CPilot ${version}`}\n`)
  console.log(`→ Release 正文：${target}（${fullNotes.split('\n').length} 行，未截断）`)
}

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
console.log('\n→ 更新弹窗将显示：')
for (const line of notes.split('\n')) console.log(`  ${line}`)
console.log('→ 上传时务必把 latest.json 与它描述的 exe 一起放到同一目录，缺一不可。')
console.log('  校验：curl -I <asset url> 应返回 200，且 Content-Length 与 size 一致。')
