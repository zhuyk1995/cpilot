import assert from 'node:assert/strict'
import test from 'node:test'
import { parseGithubRelease, pickNewestGithubRelease, selectGithubAsset } from './github-feed.ts'

const WIN_ASSET = /^AIGC-Studio-\d+\.\d+\.\d+-win-x64\.exe$/i

const payload = (tag: string, names: string[]) => ({
  tag_name: tag,
  assets: names.map((name) => ({
    name,
    browser_download_url: `https://github.com/lei-q/callfans-aigc-studio/releases/download/${tag}/${name}`
  }))
})

test('从 GitHub release 响应里挑出 Windows 安装包', () => {
  const release = parseGithubRelease(
    payload('v0.4.42', ['AIGC-Studio-0.4.42-mac-arm64.dmg', 'AIGC-Studio-0.4.42-win-x64.exe']),
    WIN_ASSET
  )
  assert.equal(release?.version, '0.4.42')
  assert.equal(release?.fileName, 'AIGC-Studio-0.4.42-win-x64.exe')
  assert.ok(release?.downloadUrl.includes('AIGC-Studio-0.4.42-win-x64.exe'))

  assert.equal(parseGithubRelease(payload('v0.4.42', ['SHA256SUMS.txt']), WIN_ASSET), undefined)
  assert.equal(parseGithubRelease({ assets: [] }, WIN_ASSET), undefined)
  assert.equal(parseGithubRelease(null, WIN_ASSET), undefined)
})

test('多个 release 时取版本号最大的', () => {
  const newest = pickNewestGithubRelease(
    [payload('v0.4.42', ['AIGC-Studio-0.4.42-win-x64.exe']), payload('v0.4.41', ['AIGC-Studio-0.4.41-win-x64.exe'])],
    WIN_ASSET
  )
  assert.equal(newest?.version, '0.4.42')
})

test('按平台挑资产：Windows 拿 exe、mac 拿 dmg，且带上 GitHub 的 sha256 与体积', () => {
  const release = {
    tag_name: 'v0.1.38',
    assets: [
      {
        name: 'Loop_0.1.38_windows_x64-setup.exe',
        browser_download_url:
          'https://github.com/lei-q/loop-releases/releases/download/v0.1.38/Loop_0.1.38_windows_x64-setup.exe',
        digest: 'sha256:ef4623f83cb89d9844aafc26db212d15043cde97d603a369fdb888a265f28747',
        size: 50104281
      },
      {
        name: 'Loop_0.1.38_macos_arm64.dmg',
        browser_download_url:
          'https://github.com/lei-q/loop-releases/releases/download/v0.1.38/Loop_0.1.38_macos_arm64.dmg',
        digest: 'sha256:adeac50a38a336241a444ecee8308d3d45528f60d6a4dd07b54849b7abcbfb71',
        size: 51237495
      },
      {
        name: 'Loop_0.1.38_macos_x64.dmg',
        browser_download_url:
          'https://github.com/lei-q/loop-releases/releases/download/v0.1.38/Loop_0.1.38_macos_x64.dmg',
        digest: 'sha256:265060e0485bbf7cf14d2a61e099693cc21468bc8622e4e2df3d51c16fc72bff',
        size: 55483710
      }
    ]
  }

  const win = selectGithubAsset(release, { platform: 'win32', arch: 'x64' })
  assert.equal(win?.fileName, 'Loop_0.1.38_windows_x64-setup.exe')
  assert.equal(win?.sha256, 'ef4623f83cb89d9844aafc26db212d15043cde97d603a369fdb888a265f28747')
  assert.equal(win?.sizeHint, '约 48MB')

  const arm = selectGithubAsset(release, { platform: 'darwin', arch: 'arm64' })
  assert.equal(arm?.fileName, 'Loop_0.1.38_macos_arm64.dmg')
  assert.equal(arm?.sha256, 'adeac50a38a336241a444ecee8308d3d45528f60d6a4dd07b54849b7abcbfb71')

  const intel = selectGithubAsset(release, { platform: 'darwin', arch: 'x64' })
  assert.equal(intel?.fileName, 'Loop_0.1.38_macos_x64.dmg')
})

test('只有别的平台的包时返回 undefined：宁可报「暂无」也不下错包', () => {
  const release = {
    tag_name: 'v0.1.38',
    assets: [
      {
        name: 'Loop_0.1.38_windows_x64-setup.exe',
        browser_download_url:
          'https://github.com/lei-q/loop-releases/releases/download/v0.1.38/Loop_0.1.38_windows_x64-setup.exe',
        digest: 'sha256:ef4623f83cb89d9844aafc26db212d15043cde97d603a369fdb888a265f28747'
      }
    ]
  }
  assert.equal(selectGithubAsset(release, { platform: 'darwin', arch: 'arm64' }), undefined)
})

test('没有 digest 的老响应不编造摘要', () => {
  const release = {
    tag_name: 'v0.4.42',
    assets: [
      {
        name: 'AIGC-Studio-0.4.42-win-x64.exe',
        browser_download_url:
          'https://github.com/lei-q/callfans-aigc-studio/releases/download/v0.4.42/AIGC-Studio-0.4.42-win-x64.exe'
      }
    ]
  }
  const win = selectGithubAsset(release, { platform: 'win32', arch: 'x64' })
  assert.equal(win?.sha256, undefined)
  assert.equal(win?.sizeHint, undefined)
})
