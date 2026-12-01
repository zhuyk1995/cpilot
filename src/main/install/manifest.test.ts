import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installerInfo, loadInstallers, resetInstallerCache } from './manifest.ts'
import { setLoopFeedEnabled } from './loop-feed.ts'
import { isOfficialDownloadUrl } from '../local/targets.ts'

// 单测不依赖外网：Loop 的版本检查走 build/apps.json 里的写死值
setLoopFeedEnabled(false)

async function withManifest(apps: unknown[]): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-manifest-'))
  const file = join(dir, 'apps.json')
  await writeFile(file, JSON.stringify({ version: 1, apps }))
  process.env['CPILOT_APPS_MANIFEST'] = file
  resetInstallerCache()
}

test('清单覆盖默认下载页并带出最新版本', async () => {
  await withManifest([
    { targetId: 'claude', pageUrl: 'https://claude.example/download', latestVersion: '9.9.9' }
  ])

  const entries = await loadInstallers(true)
  const claude = entries.find((item) => item.targetId === 'claude')

  assert.equal(claude?.latestVersion, '9.9.9')
  assert.equal(claude?.pageUrl, 'https://claude.example/download')
})

test('五个应用都在安装包清单里：DeepSeek 是本机桌面应用，不是网页', async () => {
  await withManifest([
    { targetId: 'deepseek', pageUrl: 'https://www.deepseek.com/harness/' }
  ])

  const entries = await loadInstallers(true)
  assert.equal(entries.length, 5)
  const deepseek = entries.find((item) => item.targetId === 'deepseek')
  assert.equal(deepseek?.pageUrl, 'https://www.deepseek.com/harness/')
  assert.equal((await installerInfo('deepseek', true))?.pageUrl, 'https://www.deepseek.com/harness/')
})

test('DeepSeek 拒绝第三方打包站 / 网盘镜像的下载直链', async () => {
  await withManifest([
    {
      targetId: 'deepseek',
      pageUrl: 'https://www.deepseek.com/harness/',
      downloadUrl: 'https://middleman.example/setup.exe',
      sha256: 'deadbeef'
    }
  ])

  const info = await installerInfo('deepseek', true)
  assert.equal(info?.hasDirectDownload, false)
  assert.equal(info?.downloadUrl, undefined)
})

test('DeepSeek 接受官方域名的下载直链', async () => {
  await withManifest([
    {
      targetId: 'deepseek',
      pageUrl: 'https://www.deepseek.com/harness/',
      downloadUrl: 'https://download.deepseek.com/dsh-latest-windows-x64.exe'
    }
  ])

  const info = await installerInfo('deepseek', true)
  assert.equal(info?.hasDirectDownload, true)
  assert.equal(info?.downloadUrl, 'https://download.deepseek.com/dsh-latest-windows-x64.exe')
})

test('官方直链白名单：只认 deepseek.com 与 deepseek-ai 的 GitHub Release', () => {
  assert.equal(isOfficialDownloadUrl('https://download.deepseek.com/dsh.exe'), true)
  assert.equal(
    isOfficialDownloadUrl('https://github.com/deepseek-ai/deepseek-harness/releases/download/v0.1/setup.exe'),
    true
  )
  assert.equal(
    isOfficialDownloadUrl('https://github.com/someone-else/dsh-desktop/releases/download/v1/setup.exe'),
    false
  )
  assert.equal(isOfficialDownloadUrl('https://pan.quark.cn/s/abc'), false)
  assert.equal(isOfficialDownloadUrl('http://download.deepseek.com/dsh.exe'), false)
  assert.equal(isOfficialDownloadUrl(undefined), false)
})

test('清单缺失或损坏时退化为五个内置默认值', async () => {
  process.env['CPILOT_APPS_MANIFEST'] = join(tmpdir(), 'not-exists-cpilot', 'apps.json')
  resetInstallerCache()

  const entries = await loadInstallers(true)
  assert.equal(entries.length, 5)
  assert.ok(entries.every((item) => item.pageUrl.startsWith('https://')))
  assert.ok(entries.find((item) => item.targetId === 'deepseek'))
})
