import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installerInfo, loadInstallers, peekInstallers, resetInstallerCache } from './manifest.ts'
import { setChatgptFeedEnabled } from './chatgpt-feed.ts'
import { setLoopFeedEnabled } from './loop-feed.ts'
import { setGithubFeedEnabled } from './github-feed.ts'
import { isOfficialDownloadFor, isOfficialDownloadUrl } from '../local/targets.ts'

// 单测不依赖外网：Loop 的版本检查走 build/apps.json 里的写死值
setLoopFeedEnabled(false)
// AIGC 的 GitHub 查询与 ChatGPT 的商店目录查询也要关掉，整个文件彻底离线
setGithubFeedEnabled(false)
setChatgptFeedEnabled(false)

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

test('六个应用都在安装包清单里：DeepSeek 是本机桌面应用，不是网页', async () => {
  await withManifest([
    { targetId: 'deepseek', pageUrl: 'https://www.deepseek.com/harness/' }
  ])

  const entries = await loadInstallers(true)
  assert.equal(entries.length, 6)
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

test('官方直链白名单按应用分：DeepSeek 只认 deepseek-ai，AIGC 只认自家仓库', () => {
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

  assert.equal(
    isOfficialDownloadFor('aigc-studio', 'https://github.com/lei-q/callfans-aigc-studio/releases/download/v1/a.exe'),
    true
  )
  assert.equal(
    isOfficialDownloadFor('aigc-studio', 'https://github.com/deepseek-ai/deepseek-harness/releases/download/v1/a.exe'),
    false
  )
  // DeepSeek 不能借道别家仓库
  assert.equal(
    isOfficialDownloadFor('deepseek', 'https://github.com/lei-q/callfans-aigc-studio/releases/download/v1/a.exe'),
    false
  )
})

test('ChatGPT 只认 oaistatic.com；Claude / Claude Code 不接受任何直链', () => {
  const msix = 'https://persistent.oaistatic.com/codex-app-prod/releases/26.1201.5006.0/ChatGPT-x64.msix'
  assert.equal(isOfficialDownloadFor('chatgpt', msix), true)
  assert.equal(isOfficialDownloadFor('chatgpt', 'https://mirror.example/ChatGPT-x64.msix'), false)
  // 按地区分发的官方域名也不能进：国内不可达，装不上就等于没直链
  assert.equal(isOfficialDownloadFor('claude', 'https://downloads.claude.ai/releases/x.exe'), false)
  assert.equal(isOfficialDownloadFor('claude-code', 'https://downloads.claude.ai/claude-code-releases/x/claude.exe'), false)
})

test('矩阵里混进第三方直链时只留下可信的那几格', async () => {
  await withManifest([
    {
      targetId: 'deepseek',
      pageUrl: 'https://www.deepseek.com/harness/',
      downloads: {
        'win32-x64': { url: 'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe' },
        'darwin-arm64': { url: 'https://pan.quark.cn/s/abc' }
      }
    }
  ])

  const entries = await loadInstallers(true, WIN)
  const deepseek = entries.find((item) => item.targetId === 'deepseek')
  assert.equal(deepseek?.downloadUrl, 'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe')
  assert.deepEqual(Object.keys(deepseek?.downloads ?? {}), ['win32-x64'])
})

test('清单缺失或损坏时退化为六个内置默认值', async () => {
  process.env['CPILOT_APPS_MANIFEST'] = join(tmpdir(), 'not-exists-cpilot', 'apps.json')
  resetInstallerCache()

  const entries = await loadInstallers(true)
  assert.equal(entries.length, 6)
  assert.ok(entries.every((item) => item.pageUrl.startsWith('https://')))
  assert.ok(entries.find((item) => item.targetId === 'deepseek'))
})

const WIN = { platform: 'win32', arch: 'x64' } as const

test('静态清单路径不发起任何网络请求', async () => {
  await withManifest([
    { targetId: 'loop', pageUrl: 'https://share.callfansai.com/loop/', latestVersion: '0.1.22' }
  ])
  // 故意打开实时查询：静态路径必须完全不碰 fetch
  setLoopFeedEnabled(true)
  setGithubFeedEnabled(true)
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = ((..._args: Parameters<typeof fetch>) => {
    calls += 1
    return Promise.reject(new Error('offline'))
  }) as typeof fetch

  try {
    const entries = await loadInstallers(true, WIN, { live: false })
    assert.equal(calls, 0)
    assert.equal(entries.find((item) => item.targetId === 'loop')?.latestVersion, '0.1.22')
  } finally {
    globalThis.fetch = original
    setLoopFeedEnabled(false)
    setGithubFeedEnabled(false)
  }
})

test('peekInstallers：没查过返回 undefined，查过就能同步拿到', async () => {
  await withManifest([
    { targetId: 'loop', pageUrl: 'https://share.callfansai.com/loop/', latestVersion: '0.1.22' }
  ])
  assert.equal(peekInstallers(WIN), undefined)

  // 两个 feed 已关：这一次 live 加载只读本地清单文件，仍然会写进 live 缓存
  await loadInstallers(true, WIN)
  assert.equal(peekInstallers(WIN)?.length, 6)
})
