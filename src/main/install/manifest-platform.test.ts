import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setChatgptFeedEnabled } from './chatgpt-feed.ts'
import { setDeepseekFeedEnabled } from './deepseek-feed.ts'
import { setGithubFeedEnabled } from './github-feed.ts'
import { installerInfo, loadInstallers, resetInstallerCache } from './manifest.ts'
import type { TargetEnv } from './platform.ts'

/**
 * macOS 上真正会跑到的分支，本机没法真机验证（手上没有 mac），
 * 所以把平台注入进来，在 Windows 上把「该下哪个包」整条链路预演一遍。
 * 关掉两个 feed，避免测试依赖外网，只验证 apps.json 里的平台矩阵解析。
 */
setGithubFeedEnabled(false)
setChatgptFeedEnabled(false)
delete process.env['CPILOT_APPS_MANIFEST']
process.env['CPILOT_APP_PATH'] = process.cwd()

const MAC_ARM: TargetEnv = { platform: 'darwin', arch: 'arm64' }
const MAC_INTEL: TargetEnv = { platform: 'darwin', arch: 'x64' }
const WIN: TargetEnv = { platform: 'win32', arch: 'x64' }

const find = (entries: Awaited<ReturnType<typeof loadInstallers>>, id: string) =>
  entries.find((entry) => entry.targetId === id)

test('macOS Apple Silicon：AIGC Studio 拿到 arm64 的 dmg 与对应 sha', async () => {
  resetInstallerCache()
  const entries = await loadInstallers(true, MAC_ARM)
  const aigc = find(entries, 'aigc-studio')

  assert.ok(aigc?.downloadUrl?.endsWith('AIGC-Studio-0.4.42-mac-arm64.dmg'))
  assert.equal(aigc?.sha256, '6bfd09d791fff4e7b864e5245ea71354dc81032ceaaae36e594a174dff33454f')
  assert.equal(aigc?.unsupportedPlatform, false)
  // 关键：绝不能是 Windows 的 exe
  assert.equal(aigc?.downloadUrl?.includes('win-x64'), false)
})

test('macOS Intel：AIGC Studio 拿到 x64 的 dmg', async () => {
  resetInstallerCache()
  const entries = await loadInstallers(true, MAC_INTEL)
  const aigc = find(entries, 'aigc-studio')

  assert.ok(aigc?.downloadUrl?.endsWith('AIGC-Studio-0.4.42-mac-x64.dmg'))
  assert.equal(aigc?.sha256, '0a4272acae12525c671b194ac611540dcf3ab02f27fe9a73c1aaccff00c9d77e')
})

test('macOS 上 Loop 现在有包：Apple Silicon 拿 arm64 dmg', async () => {
  resetInstallerCache()
  const entries = await loadInstallers(true, MAC_ARM)
  const loop = find(entries, 'loop')

  assert.ok(loop?.downloadUrl?.endsWith('Loop_0.1.38_macos_arm64.dmg'))
  assert.equal(loop?.sha256, 'adeac50a38a336241a444ecee8308d3d45528f60d6a4dd07b54849b7abcbfb71')
  assert.equal(loop?.unsupportedPlatform, false)
  // 关键：绝不能是 Windows 的 exe
  assert.equal(loop?.downloadUrl?.includes('windows'), false)

  const info = await installerInfo('loop', false, MAC_ARM)
  assert.equal(info?.hasDirectDownload, true)
})

test('macOS Intel 拿 Loop 的 x64 dmg，不是 arm64', async () => {
  resetInstallerCache()
  const entries = await loadInstallers(true, MAC_INTEL)
  const loop = find(entries, 'loop')

  assert.ok(loop?.downloadUrl?.endsWith('Loop_0.1.38_macos_x64.dmg'))
  assert.equal(loop?.sha256, '265060e0485bbf7cf14d2a61e099693cc21468bc8622e4e2df3d51c16fc72bff')
})

test('Windows 不回归：Loop 与 AIGC 仍然拿到各自的 exe', async () => {
  resetInstallerCache()
  const entries = await loadInstallers(true, WIN)

  const loop = find(entries, 'loop')
  assert.ok(loop?.downloadUrl?.endsWith('Loop_0.1.38_windows_x64-setup.exe'))
  assert.equal(loop?.sha256, 'ef4623f83cb89d9844aafc26db212d15043cde97d603a369fdb888a265f28747')
  assert.equal(loop?.unsupportedPlatform, false)

  const aigc = find(entries, 'aigc-studio')
  assert.ok(aigc?.downloadUrl?.endsWith('AIGC-Studio-0.4.42-win-x64.exe'))
  assert.equal(aigc?.sha256, 'b4016581e40fa62b2f20af18da6d20c164853ae45268d4d4283c833dc46170bc')
})

test('外部清单只给 Windows 直链时，macOS 不会误用', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-platform-'))
  const file = join(dir, 'apps.json')
  await writeFile(
    file,
    JSON.stringify({
      version: 1,
      apps: [
        {
          targetId: 'loop',
          pageUrl: 'https://github.com/lei-q/loop-releases/releases/latest',
          downloadUrl:
            'https://github.com/lei-q/loop-releases/releases/download/v0.1.38/Loop_0.1.38_windows_x64-setup.exe',
          sha256: 'ef4623f83cb89d9844aafc26db212d15043cde97d603a369fdb888a265f28747',
          latestVersion: '0.1.38'
        }
      ]
    })
  )

  process.env['CPILOT_APPS_MANIFEST'] = file
  try {
    resetInstallerCache()
    const mac = await loadInstallers(true, MAC_ARM)
    const loop = find(mac, 'loop')
    assert.equal(loop?.downloadUrl, undefined, 'mac 上必须拒绝这条 Windows 直链')
    assert.equal(loop?.unsupportedPlatform, true)

    resetInstallerCache()
    const win = await loadInstallers(true, WIN)
    assert.ok(find(win, 'loop')?.downloadUrl?.includes('windows_x64'))
  } finally {
    delete process.env['CPILOT_APPS_MANIFEST']
    resetInstallerCache()
  }
})

test('Claude / Claude Code 没有直链：不误标平台不支持，也不给任何平台的包', async () => {
  resetInstallerCache()
  const entries = await loadInstallers(true, MAC_ARM)
  for (const id of ['claude', 'claude-code'] as const) {
    const entry = find(entries, id)
    assert.equal(entry?.downloadUrl, undefined)
    assert.notEqual(entry?.unsupportedPlatform, true, `${id} 没有直链不等于平台不支持`)
  }
})

test('DeepSeek 与 ChatGPT 各平台都有包：mac 拿 dmg，win 拿 exe / msix', async () => {
  resetInstallerCache()
  const mac = await loadInstallers(true, MAC_ARM)
  assert.ok(find(mac, 'deepseek')?.downloadUrl?.endsWith('dsh-latest-macos-arm64.dmg'))
  assert.ok(find(mac, 'chatgpt')?.downloadUrl?.endsWith('ChatGPT.dmg'))

  resetInstallerCache()
  const intel = await loadInstallers(true, MAC_INTEL)
  assert.ok(find(intel, 'deepseek')?.downloadUrl?.endsWith('dsh-latest-macos-x64.dmg'))

  resetInstallerCache()
  const win = await loadInstallers(true, WIN)
  assert.ok(find(win, 'deepseek')?.downloadUrl?.endsWith('dsh-latest-windows-x64.exe'))
  assert.ok(find(win, 'chatgpt')?.downloadUrl?.endsWith('.msix'))
  // 关键：Windows 绝不能拿到 mac 的 dmg
  assert.equal(find(win, 'chatgpt')?.downloadUrl?.includes('.dmg'), false)
})
