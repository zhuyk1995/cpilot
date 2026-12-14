#!/usr/bin/env node
/**
 * 验证「平台下发的 sk 到底写进哪个配置文件了」。
 *
 * 为什么需要它：密钥只在写入那一刻存在于内存里，落盘后要么被应用自己再加密一次
 * （Claude 桌面端写进去后变成 `__sealed__:v1:…`），要么只留尾号（vault.bin 的 hint），
 * 光看界面无法确认写的是哪一把、写没写进去。
 *
 * 三类证据，任一条成立即可确认「写进去了」：
 *   1. 与 vault.bin 的 hint 比对 —— 最直接，但只在已登录且保存过密钥时可用；
 *   2. 三个配置文件之间互相比对 —— 不依赖 vault，已登录但 vault 被清掉时仍能查；
 *   3. 文件 mtime —— 确认这次操作真的动过文件（配合应用日志的 `local:access:write <id> ok`）。
 *
 * 尾号一致 = 同一把；不一致 = 被别的工具改过，或压根没写进去。
 *
 * Loop / DeepSeek / AIGC Studio 是自管理应用，CPilot 按设计不写它们的配置
 * （writeAccess 直接返回 not_configurable），这里只报它们自己的 apiKey 是否为空，
 * 用来解释「为什么打开 Loop 没有 sk」。
 *
 * 用法：npm run verify:access
 */
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readAccess } from '../src/main/local/access.ts'

const home = homedir()
const appData = process.env['APPDATA'] ?? join(home, 'AppData', 'Roaming')
const vaultPath = join(appData, 'CPilot', 'vault.bin')
const PLATFORM_GATEWAY = process.env['CPILOT_GATEWAY_URL'] ?? 'https://api.callfansai.com'

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** vault 信封里 hint 是明文的尾号；payload 由 safeStorage 加密，外部解不开 */
function vaultHint() {
  const envelope = readJson(vaultPath)
  if (!envelope?.hint) return { hint: undefined, updatedAt: undefined }
  return { hint: envelope.hint, updatedAt: envelope.updatedAt }
}

function mtimeOf(path) {
  try {
    return statSync(path).mtime.toISOString()
  } catch {
    return undefined
  }
}

/** Loop / DeepSeek / AIGC Studio 自己的配置，CPilot 不碰 */
function selfManagedKeys() {
  const loop = readJson(join(home, '.loop', 'settings.json'))
  const providers = loop?.providers ?? {}
  return Object.entries(providers).map(([id, item]) => ({
    app: 'loop',
    provider: id,
    baseUrl: item?.baseUrl ?? '',
    keyLength: String(item?.apiKey ?? '').length
  }))
}

const { hint, updatedAt } = vaultHint()
console.log(`CPilot vault      ${vaultPath}`)
console.log(`                  尾号 ${hint ?? '(未保存密钥：未登录，或已退出登录)'}`)
console.log(`                  更新于 ${updatedAt ?? '-'}\n`)

const rows = []
for (const id of ['claude', 'claude-code', 'chatgpt', 'deepseek', 'loop', 'aigc-studio', 'callfans-lite']) {
  const state = await readAccess(id)
  rows.push({
    app: id,
    method: state.method ?? '-',
    baseUrl: state.baseUrl ?? '-',
    tail: state.tokenTail ?? '-',
    configured: state.configured,
    path: state.configPath ?? '-',
    note: state.note ?? '',
    same: Boolean(state.tokenTail) && state.tokenTail === hint
  })
}

for (const row of rows) {
  const mark = row.tail === '-' ? '·' : row.same ? '✔' : '✖'
  console.log(
    `${mark} ${row.app.padEnd(12)} ${row.configured ? '已接入' : '未接入'}  尾号 ${row.tail.padEnd(6)} ${row.baseUrl}`
  )
  if (row.path !== '-') {
    const mtime = mtimeOf(row.path)
    console.log(`  ${row.path}${mtime ? `\n  最后修改 ${mtime}` : ''}`)
  }
  // Claude 桌面端把密钥再加密一次，从文件里读不出尾号，只能确认网关已写入
  if (row.app === 'claude' && row.configured && row.tail === '-') {
    console.log('  （密钥已由 Claude 自身加密保存，文件里读不到尾号，只能核对网关地址）')
  }
}

console.log('\n自管理应用（CPilot 按设计不写这些配置，需在应用内自己填）：')
for (const item of selfManagedKeys()) {
  console.log(
    `  ${item.app} / ${item.provider}  baseUrl=${item.baseUrl || '-'}  apiKey=${
      item.keyLength > 0 ? `已填（${item.keyLength} 字符）` : '空'
    }`
  )
}

const problems = []

// 1) 与 vault 比对
const mismatched = rows.filter((row) => row.configured && row.tail !== '-' && !row.same)
if (hint && mismatched.length > 0) {
  problems.push(
    `${mismatched.length} 个已接入应用的尾号与 vault 不一致：${mismatched.map((row) => row.app).join(' / ')}` +
      '\n  这些文件里的 sk 不是平台这次下发的那把（可能被别的工具改过，或写入后又被覆盖）。'
  )
}

// 2) 不依赖 vault：三个配置文件之间互相比对
const withTail = rows.filter((row) => row.tail !== '-')
const tails = new Set(withTail.map((row) => row.tail))
if (!hint && withTail.length > 1 && tails.size > 1) {
  problems.push(
    `未登录（没有 vault 可比），但配置文件之间的尾号也不一致：${withTail
      .map((row) => `${row.app}=${row.tail}`)
      .join(' / ')}` +
      '\n  至少有一处不是同一把密钥，可能是被别的工具改过。'
  )
}

// 3) 网关与平台不同源时，平台签发的 key 在那边必然 401 —— 最常见的「密钥没生效」误判
const platformHost = new URL(PLATFORM_GATEWAY).hostname
const offHost = rows.filter((row) => row.configured && row.baseUrl !== '-' && !row.baseUrl.includes(platformHost))
if (offHost.length > 0) {
  problems.push(
    `这些应用填的不是平台网关（${platformHost}）：${offHost.map((row) => row.app).join(' / ')}` +
      '\n  平台签发的密钥只对平台网关有效；第三方网关要用它自己的密钥。'
  )
}

if (problems.length > 0) {
  for (const line of problems) console.log(`\n⚠ ${line}`)
  process.exitCode = 1
} else if (hint && rows.some((row) => row.same)) {
  console.log('\n✔ 已接入应用的密钥尾号与 vault 一致。')
} else if (hint) {
  console.log('\n· vault 里有密钥，但还没有应用接入。点详情页的「自动配置」即可写入。')
} else {
  console.log('\n· 本机未登录或未保存密钥，无法做尾号比对；先登录再运行一次。')
}

console.log(
  '\n配套证据：应用日志里每次写入都有一行 `[ipc] local:access:write <应用> ok`，' +
    `\n路径 ${join(appData, 'CPilot', 'logs')}。`
)
