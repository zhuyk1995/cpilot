#!/usr/bin/env node
/**
 * 把安装包与 latest.json 推到静态下载站（nginx WebDAV，share.callfansai.com）。
 *
 * 顺序写死在脚本里：先传安装包 -> 逐个回读 Content-Length -> 最后才传 latest.json。
 * 反过来的话，用户会先看到一个下不到的新版本。
 *
 * 用法（在项目根目录）：
 *   npm run push:share                                  # release/Onekit-Setup-<版本>-x64.exe + release/latest.json
 *   npm run push:share -- release/Onekit-Setup-0.1.11-arm64.exe
 *   npm run push:share -- --dry-run                     # 只打印将上传什么，不发请求
 *
 * 账号从环境变量读，避免进命令行历史：
 *   WEBDAV_USER=... WEBDAV_PASS=... npm run push:share
 * 没有环境变量时交互式询问；密码输入不回显。终端不是 TTY（CI）时从标准输入读。
 *
 * 可选：
 *   --base-url <url>  默认 CPILOT_DL_BASE_URL 或 https://share.callfansai.com/cpilot
 *   --user <name>     默认 WEBDAV_USER
 *   --dry-run         只做本地检查与清单比对
 *
 * 校验口径与 docs/11-update-hosting.md 一致：
 *   - 回读长度必须和本地文件逐字节相等；
 *   - HEAD 拿不到长度时退化为 Range 请求读 Content-Range；
 *   - 匿名回读一律带浏览器 UA（这台 HFS 对部分 curl UA 直接回 401）。
 */
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { createInterface } from 'node:readline'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const UA = 'Mozilla/5.0'

const argv = process.argv.slice(2)
const files = []
let baseUrl = process.env['CPILOT_DL_BASE_URL'] ?? 'https://share.callfansai.com/cpilot'
let user = process.env['WEBDAV_USER']
let dryRun = false

for (let index = 0; index < argv.length; index++) {
  const arg = argv[index]
  if (arg === '--dry-run') dryRun = true
  else if (arg === '--base-url') baseUrl = argv[++index] ?? baseUrl
  else if (arg === '--user') user = argv[++index] ?? user
  else if (arg.startsWith('-')) fail(`未知参数：${arg}`)
  else files.push(arg)
}
baseUrl = baseUrl.replace(/\/+$/, '')

if (files.length === 0) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  files.push(join(root, 'release', `Onekit-Setup-${pkg.version}-x64.exe`))
}
const manifestPath = join(root, 'release', 'latest.json')
if (files.some((file) => basename(file) === 'latest.json')) {
  const at = files.findIndex((file) => basename(file) === 'latest.json')
  files.splice(at, 1)
}
files.push(manifestPath)

const manifestName = basename(manifestPath)
const payloadFiles = files.filter((file) => basename(file) !== manifestName)

for (const file of files) {
  try {
    await stat(file)
  } catch {
    fail(`文件不存在：${file}`)
  }
}

/** 本地文件大小与 sha256，清单核对与回读校验都用它 */
async function fingerprint(path) {
  const { size } = await stat(path)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return { size, sha256: hash.digest('hex') }
}

async function prompt(question, { hidden = false } = {}) {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin })
    for await (const line of rl) {
      rl.close()
      return line.trim()
    }
    return ''
  }
  process.stdout.write(question)
  if (!hidden) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    return await new Promise((resolve) =>
      rl.question('', (answer) => {
        rl.close()
        resolve(answer.trim())
      })
    )
  }
  return await new Promise((resolve) => {
    const stdin = process.stdin
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', onData)
          process.stdout.write('\n')
          resolve(value)
          return
        }
        if (char === '\u0003') {
          stdin.setRawMode(false)
          process.stdout.write('\n')
          process.exit(130)
        }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1)
        else value += char
      }
    }
    stdin.on('data', onData)
  })
}

function fail(message) {
  console.error(`push-share: ${message}`)
  process.exit(1)
}

function human(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`
}

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
if (manifest.version !== pkg.version) {
  fail(`latest.json 的版本 ${manifest.version} 与 package.json ${pkg.version} 不一致，先跑 npm run release:manifest`)
}

/** 要传的每个包都必须在清单里、且 size/sha256 与磁盘一致，否则传上去的清单会描述错文件 */
const uploaded = []
for (const file of payloadFiles) {
  const name = basename(file)
  const asset = (manifest.assets ?? []).find((item) => item.name === name)
  if (!asset) fail(`latest.json 里没有 ${name}，先重新生成清单`)
  const local = await fingerprint(file)
  if (asset.size !== local.size || asset.sha256 !== local.sha256) {
    fail(`${name} 与 latest.json 不一致（磁盘 ${local.size}/${local.sha256.slice(0, 12)}，清单 ${asset.size}/${String(asset.sha256).slice(0, 12)}）`)
  }
  if (!String(asset.url).startsWith(`${baseUrl}/`)) {
    fail(`${name} 的下载地址 ${asset.url} 不在 ${baseUrl} 下`)
  }
  uploaded.push({ file, name, size: local.size })
}

if (uploaded.length === 0) fail('没有要上传的安装包；至少给一个 .exe / .dmg')

const targetOf = (name) => `${baseUrl}/${encodeURIComponent(name)}`

if (dryRun) {
  for (const item of uploaded) console.log(`[dry-run] PUT ${targetOf(item.name)} (${item.size} B)`)
  console.log(`[dry-run] PUT ${targetOf(manifestName)} (${manifest.version})`)
  process.exit(0)
}

if (!user) user = await prompt('WebDAV 用户名: ')
let password = process.env['WEBDAV_PASS']
if (!password) password = await prompt('WebDAV 密码（输入不回显）: ', { hidden: true })
if (!user || !password) fail('缺少 WebDAV 账号或密码')

const auth = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`

async function remoteLength(name) {
  const url = targetOf(name)
  const head = await fetch(url, { method: 'HEAD', headers: { 'user-agent': UA }, redirect: 'follow' })
  const length = Number(head.headers.get('content-length') ?? '')
  if (head.ok && Number.isFinite(length) && length > 0) return length
  const ranged = await fetch(url, {
    headers: { 'user-agent': UA, range: 'bytes=0-0' },
    redirect: 'follow'
  })
  const range = ranged.headers.get('content-range') ?? ''
  const total = Number(range.split('/')[1] ?? '')
  if (ranged.ok || ranged.status === 206) {
    if (Number.isFinite(total) && total > 0) return total
  }
  fail(`回读 ${url} 失败：HTTP ${head.status}/${ranged.status}，拿不到长度`)
}

async function putFile(item) {
  const url = targetOf(item.name)
  const started = Date.now()
  let sent = 0
  let lastPrint = 0
  async function* body() {
    for await (const chunk of createReadStream(item.file)) {
      sent += chunk.length
      const now = Date.now()
      if (process.stdout.isTTY && now - lastPrint > 200) {
        lastPrint = now
        const ratio = ((sent / item.size) * 100).toFixed(0)
        process.stdout.write(`\r  ${item.name} ${ratio}% (${human(sent)}/${human(item.size)})   `)
      }
      yield chunk
    }
  }
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      authorization: auth,
      'content-type': 'application/octet-stream',
      'content-length': String(item.size)
    },
    body: Readable.from(body()),
    duplex: 'half'
  })
  if (process.stdout.isTTY) process.stdout.write('\r'.padEnd(80) + '\r')
  if (!response.ok) fail(`PUT ${url} 失败：HTTP ${response.status} ${(await response.text()).slice(0, 200)}`)
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`  PUT ${item.name}  ${human(item.size)}  ${seconds}s`)
}

for (const item of uploaded) await putFile(item)

console.log('-> 校验安装包长度')
for (const item of uploaded) {
  const remote = await remoteLength(item.name)
  if (remote !== item.size) {
    fail(`${item.name} 远端 ${remote} B ≠ 本地 ${item.size} B（可能被代理压缩、或上传未完成）`)
  }
  console.log(`  [OK] ${item.name} ${remote} B`)
}

console.log('-> 发布 latest.json')
const manifestBody = await readFile(manifestPath)
const manifestResponse = await fetch(targetOf(manifestName), {
  method: 'PUT',
  headers: {
    authorization: auth,
    'content-type': 'application/json',
    'content-length': String(manifestBody.length)
  },
  body: manifestBody
})
if (!manifestResponse.ok) {
  fail(`PUT latest.json 失败：HTTP ${manifestResponse.status} ${(await manifestResponse.text()).slice(0, 200)}`)
}

console.log('-> 回读 latest.json')
let published
for (let attempt = 0; attempt < 5; attempt++) {
  const back = await fetch(targetOf(manifestName), {
    headers: { 'user-agent': UA, 'cache-control': 'no-cache' },
    redirect: 'follow'
  })
  if (!back.ok) fail(`回读 latest.json 失败：HTTP ${back.status}`)
  published = await back.json()
  const complete = uploaded.every((item) =>
    (published.assets ?? []).some((entry) => entry.name === item.name && entry.size === item.size)
  )
  if (published.version === manifest.version && complete) break
  await new Promise((resolve) => setTimeout(resolve, 1000))
}
if (!published) fail('回读 latest.json 没有拿到内容')
if (published.version !== manifest.version) {
  fail(`回读的版本是 ${published.version}，期望 ${manifest.version}`)
}
for (const item of uploaded) {
  const asset = (published.assets ?? []).find((entry) => entry.name === item.name)
  if (!asset || asset.size !== item.size) fail(`回读清单里 ${item.name} 的大小不对`)
}
console.log(`\n完成：${manifest.version}，${uploaded.length} 个安装包 + latest.json 已就位。`)
console.log(`  安装包 ${targetOf(uploaded[0].name)}`)
