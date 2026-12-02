import assert from 'node:assert/strict'
import test from 'node:test'
import { parseGithubRelease, pickNewestGithubRelease } from './github-feed.ts'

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
