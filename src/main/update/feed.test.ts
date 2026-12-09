import assert from 'node:assert/strict'
import test from 'node:test'
import {
  alignManifestAssets,
  fetchLatestRelease,
  inferPlatform,
  normalizeGiteeRelease,
  normalizeManifest,
  pickAsset
} from './feed.ts'
import type { UpdateAsset } from '../../shared/update.ts'
import { UPDATE_FEED_URL, alignAssetUrl, isLegacySource, migrateFeedUrl } from './source.ts'

const giteeBody = {
  tag_name: 'v0.1.5',
  name: 'CPilot 0.1.5',
  body: '修复登录阻塞',
  created_at: '2026-11-27T03:00:00Z',
  html_url: 'https://gitee.com/callfans/cpilot/releases/tag/v0.1.5',
  assets: [
    {
      name: 'CPilot-Setup-0.1.5-x64.exe',
      browser_download_url: 'https://gitee.com/callfans/cpilot/releases/download/v0.1.5/CPilot-Setup-0.1.5-x64.exe',
      size: 1024
    },
    {
      name: 'CPilot-0.1.5-arm64.dmg',
      browser_download_url: 'https://gitee.com/callfans/cpilot/releases/download/v0.1.5/CPilot-0.1.5-arm64.dmg',
      size: 2048
    }
  ]
}

test('Gitee Release 归一化：tag 去 v、附件按扩展名判平台', () => {
  const release = normalizeGiteeRelease(giteeBody)
  assert.ok(release)
  assert.equal(release.version, '0.1.5')
  assert.equal(release.tag, 'v0.1.5')
  assert.equal(release.notes, '修复登录阻塞')
  assert.equal(release.assets.length, 2)
  assert.equal(release.assets[0].platform, 'win32')
  assert.equal(release.assets[1].platform, 'darwin')
  assert.equal(release.assets[0].size, 1024)
})

test('缺少有效版本号时归一化返回 null', () => {
  assert.equal(normalizeGiteeRelease({ tag_name: 'nightly' }), null)
  assert.equal(normalizeGiteeRelease(null), null)
})

test('平台代理清单归一化', () => {
  const release = normalizeManifest({
    version: '0.1.6',
    notes: 'polish',
    assets: [
      {
        name: 'CPilot-Setup-0.1.6.exe',
        url: 'https://cdn/x.exe',
        sha256: 'abc123'
      }
    ]
  })
  assert.ok(release)
  assert.equal(release.version, '0.1.6')
  assert.equal(release.tag, 'v0.1.6')
  assert.equal(release.assets[0].platform, 'win32')
  assert.equal(release.assets[0].sha256, 'abc123')
})

test('按平台+架构挑安装包', () => {
  const release = normalizeGiteeRelease(giteeBody)!
  assert.equal(pickAsset(release.assets, 'win32', 'x64')?.name, 'CPilot-Setup-0.1.5-x64.exe')
  assert.equal(pickAsset(release.assets, 'darwin', 'arm64')?.name, 'CPilot-0.1.5-arm64.dmg')
  // 只有 arm64 产物时，Intel Mac 不能拿它——装上打不开，宁可报「暂无可用更新」
  assert.equal(pickAsset(release.assets, 'darwin', 'x64'), undefined)
  assert.equal(pickAsset(release.assets, 'linux', 'x64'), undefined)
})

test('三架构并存时各拿各的包：32 位系统不会下到 x64', () => {
  const make = (name: string): UpdateAsset => ({
    name,
    url: `https://example.test/${name}`,
    size: 1,
    platform: 'win32'
  })
  const assets = [
    make('CPilot-Setup-0.1.6-x64.exe'),
    make('CPilot-Setup-0.1.6-ia32.exe'),
    make('CPilot-Setup-0.1.6-arm64.exe')
  ]

  assert.equal(pickAsset(assets, 'win32', 'x64')?.name, 'CPilot-Setup-0.1.6-x64.exe')
  assert.equal(pickAsset(assets, 'win32', 'ia32')?.name, 'CPilot-Setup-0.1.6-ia32.exe')
  assert.equal(pickAsset(assets, 'win32', 'arm64')?.name, 'CPilot-Setup-0.1.6-arm64.exe')
  // 32 位系统拿到 x64 包会直接起不来，宁可报「暂无可用更新」
  assert.equal(pickAsset([make('CPilot-Setup-0.1.6-x64.exe')], 'win32', 'ia32'), undefined)
  // 64 位 Windows 能跑 32 位包（WOW64），只有 ia32 时降级可用
  assert.equal(
    pickAsset([make('CPilot-Setup-0.1.6-ia32.exe')], 'win32', 'x64')?.name,
    'CPilot-Setup-0.1.6-ia32.exe'
  )
})

test('扩展名判定', () => {
  assert.equal(inferPlatform('a.exe'), 'win32')
  assert.equal(inferPlatform('a.dmg'), 'darwin')
  assert.equal(inferPlatform('a.AppImage'), 'linux')
  assert.equal(inferPlatform('a.zip'), undefined)
})

test('404 且无令牌 → not_found，文案指向地址而不是仓库配置', async () => {
  const result = await fetchLatestRelease({
    apiBase: 'https://gitee.com/api/v5',
    owner: 'callfans',
    repo: 'cpilot',
    fetchImpl: (async () =>
      new Response(JSON.stringify({ message: 'Not Found Project' }), { status: 404 })) as typeof fetch
  })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'not_found')
  assert.match(result.message ?? '', /地址/) 
})

test('带令牌时请求头加 Authorization，成功解析', async () => {
  let seen: RequestInit | undefined
  const result = await fetchLatestRelease({
    apiBase: 'https://gitee.com/api/v5',
    owner: 'callfans',
    repo: 'cpilot',
    token: 'secret',
    fetchImpl: (async (_url: string, init: RequestInit) => {
      seen = init
      return new Response(JSON.stringify(giteeBody), { status: 200 })
    }) as unknown as typeof fetch
  })
  assert.equal(result.ok, true)
  assert.equal(result.release?.version, '0.1.5')
  const headers = seen?.headers as Record<string, string>
  assert.equal(headers.Authorization, 'token secret')
})

test('清单地址优先，且不再带 Gitee 令牌', async () => {
  let url = ''
  let headers: Record<string, string> = {}
  const result = await fetchLatestRelease({
    apiBase: 'https://gitee.com/api/v5',
    owner: 'callfans',
    repo: 'cpilot',
    token: 'secret',
    manifestUrl: 'https://account.callfansai.com/api/desktop/releases/latest',
    fetchImpl: (async (target: string, init: RequestInit) => {
      url = target
      headers = (init.headers ?? {}) as Record<string, string>
      return new Response(
        JSON.stringify({ version: '0.1.7', assets: [{ name: 'a.exe', url: 'https://cdn/a.exe' }] }),
        { status: 200 }
      )
    }) as unknown as typeof fetch
  })
  assert.equal(result.ok, true)
  assert.equal(result.release?.version, '0.1.7')
  assert.match(url, /account\.callfansai\.com/)
  assert.equal(headers.Authorization, undefined)
})

// —— 国内源切换：旧 47 慢源自动迁移 ——

const LEGACY_FEED = 'http://47.87.66.98:3000/release/cpilot/latest.json'
const LEGACY_ASSET = 'http://47.87.66.98:3000/release/cpilot/CPilot-Setup-0.1.1-x64.exe'

test('识别旧慢源，国内源与自定义域名都不误判', () => {
  assert.equal(isLegacySource(LEGACY_FEED), true)
  assert.equal(isLegacySource(LEGACY_ASSET), true)
  assert.equal(isLegacySource(UPDATE_FEED_URL), false)
  assert.equal(isLegacySource('http://127.0.0.1:8899/latest.json'), false)
  assert.equal(isLegacySource('https://cdn.example.com/a.exe'), false)
  assert.equal(isLegacySource(''), false)
})

test('清单地址：旧源迁到国内源，其他地址原样保留', () => {
  assert.equal(migrateFeedUrl(LEGACY_FEED), UPDATE_FEED_URL)
  assert.match(UPDATE_FEED_URL, /^https:\/\/share\.callfansai\.com\/cpilot\/latest\.json$/)
  assert.equal(migrateFeedUrl('http://127.0.0.1:8899/latest.json'), 'http://127.0.0.1:8899/latest.json')
  assert.equal(migrateFeedUrl('https://cdn.example.com/latest.json'), 'https://cdn.example.com/latest.json')
})

test('asset 地址：旧源改到清单同目录，同名文件走国内快线', () => {
  const aligned = alignAssetUrl(LEGACY_ASSET, UPDATE_FEED_URL)
  assert.equal(aligned.rewritten, true)
  assert.equal(aligned.url, 'https://share.callfansai.com/cpilot/CPilot-Setup-0.1.1-x64.exe')

  // feedUrl 本身还是旧地址时也先迁移再取目录
  assert.equal(
    alignAssetUrl(LEGACY_ASSET, LEGACY_FEED).url,
    'https://share.callfansai.com/cpilot/CPilot-Setup-0.1.1-x64.exe'
  )

  // 已经指向国内源/第三方 CDN 的不改写
  const modern = alignAssetUrl('https://share.callfansai.com/cpilot/a.exe', UPDATE_FEED_URL)
  assert.equal(modern.rewritten, false)
  assert.equal(modern.url, 'https://share.callfansai.com/cpilot/a.exe')
  const cdn = alignAssetUrl('https://cdn.example.com/a.exe', UPDATE_FEED_URL)
  assert.equal(cdn.rewritten, false)
})

test('跨源改写后丢弃失效的 size/sha256，已在国内源的资产保留校验值', () => {
  const release = normalizeManifest({
    version: '0.1.1',
    assets: [
      {
        name: 'CPilot-Setup-0.1.1-x64.exe',
        url: LEGACY_ASSET,
        size: 124342504,
        sha256: 'cb521560886676f101f433a5e4fba71f7ef82b5140b507da94c47cb4bb75ebcf'
      },
      {
        name: 'CPilot-Setup-0.1.2-x64.exe',
        url: 'https://share.callfansai.com/cpilot/CPilot-Setup-0.1.2-x64.exe',
        size: 124448207,
        sha256: '10de39969273e2ef11a56830c38897b08b46973b68b8bddd3a1c1fd40a0e6662'
      }
    ]
  })!
  const aligned = alignManifestAssets(release, UPDATE_FEED_URL)
  assert.equal(aligned.assets[0].url, 'https://share.callfansai.com/cpilot/CPilot-Setup-0.1.1-x64.exe')
  assert.equal(aligned.assets[0].size, 0)
  assert.equal(aligned.assets[0].sha256, undefined)
  assert.equal(aligned.assets[1].size, 124448207)
  assert.equal(aligned.assets[1].sha256, '10de39969273e2ef11a56830c38897b08b46973b68b8bddd3a1c1fd40a0e6662')
})

test('端到端：拉到仍指向旧源的清单，下载地址自动落到国内源', async () => {
  const result = await fetchLatestRelease({
    apiBase: 'https://gitee.com/api/v5',
    owner: 'callfans',
    repo: 'cpilot',
    manifestUrl: UPDATE_FEED_URL,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          version: '0.1.1',
          assets: [{ name: 'CPilot-Setup-0.1.1-x64.exe', url: LEGACY_ASSET, size: 124342504, sha256: 'deadbeef' }]
        }),
        { status: 200 }
      )) as unknown as typeof fetch
  })
  assert.equal(result.ok, true)
  const asset = result.release?.assets[0]
  assert.equal(asset?.url, 'https://share.callfansai.com/cpilot/CPilot-Setup-0.1.1-x64.exe')
  assert.equal(asset?.size, 0)
  assert.equal(asset?.sha256, undefined)
})

test('服务端清单换成新地址后不再改写，校验值完整保留', async () => {
  const goodUrl = 'https://share.callfansai.com/cpilot/CPilot-Setup-0.1.3-x64.exe'
  const result = await fetchLatestRelease({
    apiBase: 'https://gitee.com/api/v5',
    owner: 'callfans',
    repo: 'cpilot',
    manifestUrl: UPDATE_FEED_URL,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          version: '0.1.3',
          assets: [{ name: 'CPilot-Setup-0.1.3-x64.exe', url: goodUrl, size: 124448207, sha256: 'abc123' }]
        }),
        { status: 200 }
      )) as unknown as typeof fetch
  })
  assert.equal(result.ok, true)
  assert.equal(result.release?.assets[0].url, goodUrl)
  assert.equal(result.release?.assets[0].size, 124448207)
  assert.equal(result.release?.assets[0].sha256, 'abc123')
})

test('Apple Silicon 可降级到 Intel 包，反向不行', () => {
  const both = normalizeManifest({
    version: '0.2.0',
    assets: [
      { name: 'CPilot-0.2.0-arm64.dmg', url: 'https://cdn/arm64.dmg' },
      { name: 'CPilot-0.2.0-x64.dmg', url: 'https://cdn/x64.dmg' }
    ]
  })!
  assert.equal(pickAsset(both.assets, 'darwin', 'arm64')?.name, 'CPilot-0.2.0-arm64.dmg')
  assert.equal(pickAsset(both.assets, 'darwin', 'x64')?.name, 'CPilot-0.2.0-x64.dmg')

  const intelOnly = normalizeManifest({
    version: '0.2.0',
    assets: [{ name: 'CPilot-0.2.0-x64.dmg', url: 'https://cdn/x64.dmg' }]
  })!
  assert.equal(pickAsset(intelOnly.assets, 'darwin', 'arm64')?.name, 'CPilot-0.2.0-x64.dmg')

  const armOnly = normalizeManifest({
    version: '0.2.0',
    assets: [{ name: 'CPilot-0.2.0-arm64.dmg', url: 'https://cdn/arm64.dmg' }]
  })!
  assert.equal(pickAsset(armOnly.assets, 'darwin', 'x64'), undefined)
  assert.equal(pickAsset(armOnly.assets, 'win32', 'x64'), undefined)
})
