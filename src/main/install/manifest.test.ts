import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installerInfo, loadInstallers, peekInstallers, resetInstallerCache } from './manifest.ts'
import { setChatgptFeedEnabled } from './chatgpt-feed.ts'
import { setGithubFeedEnabled } from './github-feed.ts'
import { setVersionFeedEnabled, resetVersionFeedCache } from './claude-feed.ts'
import { setDeepseekFeedEnabled, resetDeepseekFeedCache } from './deepseek-feed.ts'
import { isOfficialDownloadFor, isOfficialDownloadUrl } from '../local/targets.ts'

// 单测不依赖外网：Loop 与 AIGC 走 GitHub Releases，ChatGPT 走商店目录，
// Claude / Claude Code 走 winget 与 npm，DeepSeek 读安装包 PE 头，全部关掉
setGithubFeedEnabled(false)
setChatgptFeedEnabled(false)
setVersionFeedEnabled(false)
setDeepseekFeedEnabled(false)

async function withManifest(apps: unknown[]): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-manifest-'))
  const file = join(dir, 'apps.json')
  await writeFile(file, JSON.stringify({ version: 1, apps }))
  process.env['CPILOT_APPS_MANIFEST'] = file
  resetInstallerCache()
  // 版本源有自己的 6 小时缓存，用例之间必须清掉，否则前一个用例的假响应会漏到下一个
  resetVersionFeedCache()
  resetDeepseekFeedCache()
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
    { targetId: 'loop', pageUrl: 'https://github.com/lei-q/loop-releases/releases/latest', latestVersion: '0.1.22' }
  ])
  // 故意打开实时查询：静态路径必须完全不碰 fetch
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
    setGithubFeedEnabled(false)
  }
})

test('peekInstallers：没查过返回 undefined，查过就能同步拿到', async () => {
  await withManifest([
    { targetId: 'loop', pageUrl: 'https://github.com/lei-q/loop-releases/releases/latest', latestVersion: '0.1.22' }
  ])
  assert.equal(peekInstallers(WIN), undefined)

  // feed 已关：这一次 live 加载只读本地清单文件，仍然会写进 live 缓存
  await loadInstallers(true, WIN)
  assert.equal(peekInstallers(WIN)?.length, 6)
})

test('Claude 桌面端只补版本不补直链：包在境外，界面保持「去官网」', async () => {
  await withManifest([{ targetId: 'claude', pageUrl: 'https://claude.com/download' }])
  setVersionFeedEnabled(true)
  const original = globalThis.fetch
  const calls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString()
    calls.push(url)
    if (url.includes('Anthropic/Claude.atom')) {
      return new Response('New version: Anthropic.Claude version 18.35363.2 (#497428)', {
        status: 200
      })
    }
    if (url.includes('Anthropic.Claude.installer.yaml')) {
      return new Response('  PackageFamilyName: Claude_pzs8sxrjxfjjc\n', { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch

  try {
    const entries = await loadInstallers(true, WIN)
    const claude = entries.find((item) => item.targetId === 'claude')
    assert.equal(claude?.latestVersion, '18.35363.2')
    assert.equal(claude?.latestPackageFamily, 'Claude_pzs8sxrjxfjjc')
    // 关键：只有版本，没有直链（downloads.claude.ai 国内不可达）
    assert.equal(claude?.downloadUrl, undefined)
    // 两跳：目录列表 + 该版本的清单（claude-code 的 npm 查询是另一条源，不计入这里）
    assert.equal(calls.filter((url) => url.includes('Anthropic/Claude')).length, 2)
  } finally {
    globalThis.fetch = original
    setVersionFeedEnabled(false)
setDeepseekFeedEnabled(false)
  }
})

test('Claude Code 版本来自 npm registry', async () => {
  await withManifest([{ targetId: 'claude-code', pageUrl: 'https://code.claude.com/docs/en/setup' }])
  setVersionFeedEnabled(true)
  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString()
    if (url.includes('registry.npmjs.org')) {
      return new Response(JSON.stringify({ version: '2.1.337' }), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch

  try {
    const entries = await loadInstallers(true, WIN)
    const claudeCode = entries.find((item) => item.targetId === 'claude-code')
    assert.equal(claudeCode?.latestVersion, '2.1.337')
    assert.equal(claudeCode?.downloadUrl, undefined)
  } finally {
    globalThis.fetch = original
    setVersionFeedEnabled(false)
setDeepseekFeedEnabled(false)
  }
})

test('macOS 上不拿 winget 的 Windows 版本号比 Claude', async () => {
  await withManifest([{ targetId: 'claude', pageUrl: 'https://claude.com/download' }])
  setVersionFeedEnabled(true)
  const original = globalThis.fetch
  const calls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(typeof input === 'string' ? input : input.toString())
    return new Response('[]', { status: 200 })
  }) as typeof fetch

  try {
    const mac = { platform: 'darwin', arch: 'arm64' } as const
    const entries = await loadInstallers(true, mac)
    assert.equal(calls.filter((url) => url.includes('winget-pkgs')).length, 0)
    assert.equal(entries.find((item) => item.targetId === 'claude')?.latestVersion, undefined)
  } finally {
    globalThis.fetch = original
    setVersionFeedEnabled(false)
setDeepseekFeedEnabled(false)
  }
})

test('DeepSeek 版本从安装包 PE 头读出来，与官方直链一起工作', async () => {
  await withManifest([
    {
      targetId: 'deepseek',
      pageUrl: 'https://www.deepseek.com/harness/',
      downloads: {
        'win32-x64': {
          url: 'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe',
          sizeHint: '约 286MB'
        }
      }
    }
  ])
  setDeepseekFeedEnabled(true)
  const original = globalThis.fetch
  const ranges: string[] = []
  const bytes = readFileSync(process.execPath)
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const range = String((init?.headers as Record<string, string> | undefined)?.['range'] ?? '')
    ranges.push(range)
    const match = /bytes=(\d+)-(\d+)/.exec(range)
    if (!match) return new Response('', { status: 200 })
    const start = Number(match[1])
    const end = Math.min(Number(match[2]), bytes.length - 1)
    return new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
      status: 206,
      headers: { 'content-range': `bytes ${start}-${end}/${bytes.length}` }
    })
  }) as typeof fetch

  try {
    const entries = await loadInstallers(true, WIN)
    const deepseek = entries.find((item) => item.targetId === 'deepseek')
    // 官方不公布版本号，这个值是从安装包里读的（node.exe 当替身，值即 node 版本）
    assert.equal(deepseek?.latestVersion, process.versions.node)
    // 直链仍在：DeepSeek 是「有直链 + 有版本号」的那一类
    assert.equal(deepseek?.downloadUrl, 'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe')
    assert.ok(ranges.length >= 1)
    assert.ok(ranges.every((range) => range.startsWith('bytes=0-')))
  } finally {
    globalThis.fetch = original
    setDeepseekFeedEnabled(false)
    resetDeepseekFeedCache()
  }
})
