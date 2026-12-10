import assert from 'node:assert/strict'
import test from 'node:test'
import {
  archAcceptable,
  assetArch,
  assetMatches,
  assetPlatform,
  fileNameOf,
  installerKind,
  pickBestAsset,
  pickDownload,
  platformKey,
  type TargetEnv
} from './platform.ts'

/**
 * macOS 分支在本机没法真机跑，所以把平台当参数注入，
 * 在 Windows 上把「mac 该选哪个包」逐条预演一遍。
 */
const MAC_ARM: TargetEnv = { platform: 'darwin', arch: 'arm64' }
const MAC_INTEL: TargetEnv = { platform: 'darwin', arch: 'x64' }
const WIN: TargetEnv = { platform: 'win32', arch: 'x64' }

const AIGC_MATRIX = {
  'win32-x64': {
    url: 'https://github.com/lei-q/callfans-aigc-studio/releases/download/v0.4.42/AIGC-Studio-0.4.42-win-x64.exe',
    sha256: 'b4016581e40fa62b',
    sizeHint: '约 138MB'
  },
  'darwin-arm64': {
    url: 'https://github.com/lei-q/callfans-aigc-studio/releases/download/v0.4.42/AIGC-Studio-0.4.42-mac-arm64.dmg',
    sha256: '6bfd09d791fff4e7',
    sizeHint: '约 144MB'
  },
  'darwin-x64': {
    url: 'https://github.com/lei-q/callfans-aigc-studio/releases/download/v0.4.42/AIGC-Studio-0.4.42-mac-x64.dmg',
    sha256: '0a4272acae12525c',
    sizeHint: '约 156MB'
  }
}

test('文件名平台判定：dmg/pkg 归 mac，windows 字样与 exe 归 win', () => {
  assert.equal(assetPlatform('AIGC-Studio-0.4.42-mac-arm64.dmg'), 'darwin')
  assert.equal(assetPlatform('AIGC-Studio-0.4.42-mac-x64.zip'), 'darwin')
  assert.equal(assetPlatform('Loop_0.1.22_windows_x64-setup.exe'), 'win32')
  assert.equal(assetPlatform('AIGC-Studio-0.4.42-win-x64.exe'), 'win32')
  assert.equal(assetPlatform('AIGC-Studio-0.4.42-linux-amd64.deb'), 'linux')
  // 没有任何平台标记：不能猜，交给调用方按兜底处理
  assert.equal(assetPlatform('setup.dmg'.replace('.dmg', '.bin')), 'any')
})

test('架构判定与 Rosetta 方向：arm64 可跑 x64，反之不行', () => {
  assert.equal(assetArch('AIGC-Studio-0.4.42-mac-arm64.dmg'), 'arm64')
  assert.equal(assetArch('AIGC-Studio-0.4.42-mac-x64.dmg'), 'x64')
  assert.equal(assetArch('Loop_0.1.22_universal.dmg'), 'any')

  assert.equal(archAcceptable('arm64', 'arm64'), true)
  assert.equal(archAcceptable('x64', 'arm64'), true, 'Apple Silicon 可以跑 Intel 包')
  assert.equal(archAcceptable('arm64', 'x64'), false, 'Intel 机器跑不了 ARM 包')
})

test('ia32：32 位包能认出来，且只有 32 位系统必须拿它', () => {
  // 安装包命名（electron-builder 的 ${arch}）
  assert.equal(assetArch('CPilot-Setup-0.1.6-ia32.exe'), 'ia32')
  // x86 与 x86_64 只差一个下划线，顺序判断错了就会把 32 位当 64 位
  assert.equal(assetArch('tool-x86.exe'), 'ia32')
  assert.equal(assetArch('tool-x86_64.exe'), 'x64')
  assert.equal(assetArch('tool-win32-ia32.zip'), 'ia32')

  const WIN_IA32: TargetEnv = { platform: 'win32', arch: 'ia32' }
  // 32 位系统只能跑 32 位包：给它 x64 包会直接起不来
  assert.equal(assetMatches('CPilot-Setup-0.1.6-ia32.exe', WIN_IA32), true)
  assert.equal(assetMatches('CPilot-Setup-0.1.6-x64.exe', WIN_IA32), false)
  // 64 位系统能跑 32 位包（WOW64）
  assert.equal(archAcceptable('ia32', 'x64'), true)
  // mac 上没有 ia32
  assert.equal(archAcceptable('ia32', 'arm64'), false)
})

test('关键闸门：Windows 安装包在 macOS 上一律不匹配', () => {
  const winExe = 'AIGC-Studio-0.4.42-win-x64.exe'
  assert.equal(assetMatches(winExe, WIN), true)
  assert.equal(assetMatches(winExe, MAC_ARM), false)
  assert.equal(assetMatches(winExe, MAC_INTEL), false)

  const macDmg = 'AIGC-Studio-0.4.42-mac-arm64.dmg'
  assert.equal(assetMatches(macDmg, MAC_ARM), true)
  assert.equal(assetMatches(macDmg, WIN), false)
})

test('平台矩阵：mac 上选到 mac 的包与对应的 sha，不会串到 Windows 条目', () => {
  const entry = { downloads: AIGC_MATRIX }

  const arm = pickDownload(entry, MAC_ARM)
  assert.equal(arm.status, 'ok')
  assert.ok(arm.status === 'ok' && arm.download.url.endsWith('mac-arm64.dmg'))
  assert.equal(arm.status === 'ok' && arm.download.sha256, '6bfd09d791fff4e7')

  const intel = pickDownload(entry, MAC_INTEL)
  assert.ok(intel.status === 'ok' && intel.download.url.endsWith('mac-x64.dmg'))

  const win = pickDownload(entry, WIN)
  assert.ok(win.status === 'ok' && win.download.url.endsWith('win-x64.exe'))
})

test('矩阵里没有该平台：明确报不支持，绝不回落那条 Windows 直链', () => {
  // 假设某应用只发布了 Windows 包（矩阵里只有 win32-x64）
  const winOnly = {
    downloads: {
      'win32-x64': {
        url: 'https://github.com/lei-q/loop-releases/releases/download/v0.1.38/Loop_0.1.38_windows_x64-setup.exe',
        sha256: 'ef4623f83cb89d9844aafc26db212d15043cde97d603a369fdb888a265f28747'
      }
    }
  }

  const mac = pickDownload(winOnly, MAC_ARM)
  assert.equal(mac.status, 'unsupported-platform')
  assert.deepEqual(mac.status === 'unsupported-platform' && mac.available, ['win32-x64'])

  const win = pickDownload(winOnly, WIN)
  assert.ok(win.status === 'ok' && win.download.url.includes('windows_x64'))
})

test('只有 darwin-x64 时 Apple Silicon 走 Rosetta 降级', () => {
  const intelOnly = { downloads: { 'darwin-x64': AIGC_MATRIX['darwin-x64'] } }
  const arm = pickDownload(intelOnly, MAC_ARM)
  assert.ok(arm.status === 'ok' && arm.download.url.endsWith('mac-x64.dmg'))

  // 反过来：只有 arm64 包时，Intel 机器必须拒绝
  const armOnly = { downloads: { 'darwin-arm64': AIGC_MATRIX['darwin-arm64'] } }
  assert.equal(pickDownload(armOnly, MAC_INTEL).status, 'unsupported-platform')
})

test('老清单只有平铺直链：文件名平台不符同样拒绝，不放行可疑下载', () => {
  const legacy = {
    downloadUrl:
      'https://github.com/lei-q/callfans-aigc-studio/releases/download/v0.4.42/AIGC-Studio-0.4.42-win-x64.exe',
    sha256: 'b4016581e40fa62b'
  }

  assert.equal(pickDownload(legacy, WIN).status, 'ok')

  const mac = pickDownload(legacy, MAC_ARM)
  assert.equal(mac.status, 'unsupported-platform')

  // 没有平台标记的通用包照常放行，不能因为认不出就一律拒绝
  const generic = { downloadUrl: 'https://example.com/download/setup-1.0.0.bin' }
  assert.equal(pickDownload(generic, MAC_ARM).status, 'ok')

  assert.equal(pickDownload({}, MAC_ARM).status, 'none')
})

test('候选资产挑选：格式优先级 dmg > pkg > zip，架构精确优先', () => {
  const names = [
    'AIGC-Studio-0.4.42-mac-arm64.zip',
    'AIGC-Studio-0.4.42-mac-arm64.pkg',
    'AIGC-Studio-0.4.42-mac-arm64.dmg',
    'AIGC-Studio-0.4.42-win-x64.exe',
    'AIGC-Studio-0.4.42-linux-amd64.deb'
  ]
  assert.equal(pickBestAsset(names, MAC_ARM), 'AIGC-Studio-0.4.42-mac-arm64.dmg')
  assert.equal(pickBestAsset(names, WIN), 'AIGC-Studio-0.4.42-win-x64.exe')
  assert.equal(pickBestAsset(['AIGC-Studio-0.4.42-win-x64.exe'], MAC_ARM), undefined)
})

test('安装包类型与文件名解析', () => {
  assert.equal(installerKind('a.dmg'), 'dmg')
  assert.equal(installerKind('a.pkg'), 'pkg')
  assert.equal(installerKind('a.exe'), 'exe')
  assert.equal(installerKind('a.msixbundle'), 'msix')
  assert.equal(installerKind('a.AppImage'), 'appimage')

  assert.equal(
    fileNameOf('https://x/y/Loop_0.1.22_windows_x64-setup.exe?download=1'),
    'Loop_0.1.22_windows_x64-setup.exe'
  )
  assert.equal(fileNameOf('not a url'), '')
})

test('platformKey 与当前环境取值稳定', () => {
  assert.equal(platformKey(MAC_ARM), 'darwin-arm64')
  assert.equal(platformKey(WIN), 'win32-x64')
})
