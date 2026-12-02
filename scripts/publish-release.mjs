#!/usr/bin/env node
/**
 * 发版到 Gitee Release（App 的版本感知就靠这里产出的 Release）。
 *
 * 用法（在项目根目录）：
 *   set GITEE_TOKEN=xxxx
 *   node scripts/publish-release.mjs --tag v0.1.5 --notes docs/release-notes/0.1.5.md \
 *     --file release/CPilot-Setup-0.1.5-x64.exe
 *
 * 可选参数：
 *   --name <标题>       Release 标题，默认 "CPilot <版本>"
 *   --draft             建草稿（不发布，App 读不到）
 *   --prerelease        标记预发布（App 仍会读到，视作正式版本比较）
 *   --manifest <路径>   额外生成本地清单 JSON（给平台代理 CPILOT_UPDATE_FEED 用）
 *   --owner / --repo    默认 callfans / cpilot，也可用 GITEE_OWNER / GITEE_REPO
 *
 * 令牌要求：仓库读写权限（Gitee → 设置 → 私人令牌，勾 projects + releases）。
 * 注意：令牌只放环境变量，不要写进仓库；桌面端也不应内嵌它。
 */

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const API = process.env['GITEE_API_BASE'] ?? 'https://gitee.com/api/v5'

function parseArgs(argv) {
  const args = { files: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    const next = () => argv[++i]
    switch (key) {
      case '--tag':
        args.tag = next()
        break
      case '--name':
        args.name = next()
        break
      case '--notes':
        args.notesFile = next()
        break
      case '--file':
        args.files.push(next())
        break
      case '--manifest':
        args.manifest = next()
        break
      case '--owner':
        args.owner = next()
        break
      case '--repo':
        args.repo = next()
        break
      case '--draft':
        args.draft = true
        break
      case '--prerelease':
        args.prerelease = true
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

async function callApi(path, init) {
  const response = await fetch(`${API}${path}`, init)
  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = { raw: text.slice(0, 300) }
  }
  if (!response.ok) {
    fail(`Gitee API ${path} 失败：HTTP ${response.status} ${JSON.stringify(body)}`)
  }
  return body
}

const args = parseArgs(process.argv.slice(2))
const token = process.env['GITEE_TOKEN']
const owner = args.owner ?? process.env['GITEE_OWNER'] ?? 'callfans'
const repo = args.repo ?? process.env['GITEE_REPO'] ?? 'cpilot'

if (!token) fail('缺少 GITEE_TOKEN 环境变量')
if (!args.tag) fail('缺少 --tag，例如 --tag v0.1.5')
if (args.files.length === 0) fail('至少通过 --file 指定一个安装包')

const version = args.tag.replace(/^[vV]/, '')
const notes = args.notesFile ? readFileSync(resolve(args.notesFile), 'utf8') : `CPilot ${version}`

console.log(`→ 创建 Release ${args.tag}（${owner}/${repo}）`)
const release = await callApi(`/repos/${owner}/${repo}/releases`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  body: JSON.stringify({
    access_token: token,
    tag_name: args.tag,
    name: args.name ?? `CPilot ${version}`,
    body: notes,
    target_commitish: process.env['GITEE_BRANCH'] ?? 'main',
    prerelease: Boolean(args.prerelease),
    draft: Boolean(args.draft)
  })
})
console.log(`  release id=${release.id} url=${release.html_url}`)

const uploaded = []
for (const file of args.files) {
  const path = resolve(file)
  const stat = statSync(path)
  const name = basename(path)
  console.log(`→ 上传 ${name}（${(stat.size / 1024 / 1024).toFixed(1)} MB）`)

  const form = new FormData()
  form.set('access_token', token)
  form.set('file', new Blob([readFileSync(path)]), name)

  const asset = await callApi(`/repos/${owner}/${repo}/releases/${release.id}/attach_files`, {
    method: 'POST',
    body: form
  })
  const url = asset.browser_download_url ?? asset.url
  const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex')
  uploaded.push({ name, url, size: stat.size, sha256 })
  console.log(`  ✔ ${url}`)
  console.log(`    sha256=${sha256}`)
}

if (args.manifest) {
  const manifest = {
    version,
    tag: args.tag,
    title: args.name ?? `CPilot ${version}`,
    notes,
    publishedAt: new Date().toISOString(),
    pageUrl: release.html_url,
    assets: uploaded.map((asset) => ({
      name: asset.name,
      url: asset.url,
      size: asset.size,
      sha256: asset.sha256,
      platform: asset.name.toLowerCase().endsWith('.exe')
        ? 'win32'
        : asset.name.toLowerCase().endsWith('.dmg')
          ? 'darwin'
          : 'linux'
    }))
  }
  writeFileSync(resolve(args.manifest), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`→ 清单已写入 ${args.manifest}`)
}

console.log('\n完成。App 端读取的是「最新一个非草稿 Release」，所以：')
console.log('  1) 装包上传完成前不要发 Release，否则用户会先感知到一个下不到包的新版本；')
console.log(`  2) 本机版本 ${version} 必须大于用户当前版本号，否则不会提示。`)
