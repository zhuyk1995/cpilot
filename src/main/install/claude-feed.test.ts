import assert from 'node:assert/strict'
import test from 'node:test'
import {
  fetchLatestClaudeCodeVersion,
  fetchLatestClaudeVersion,
  matchesInstalledChannel,
  parseClaudeVersions,
  parsePackageFamily,
  resetVersionFeedCache,
  setVersionFeedEnabled
} from './claude-feed.ts'

/**
 * commit Atom 源的真实形状（截取到需要的部分）：每条 `<entry>` 的标题就是
 * `New version: Anthropic.Claude version <版本> (#PR)`。
 * 版本号是三条不同体系的号混在一起（1.x 是早期桌面端，4.x/6.x/18.x 是后续号段），
 * 所以既要挑出最大号，也不能被字典序骗到。
 */
const ATOM = [
  '<feed xmlns="http://www.w3.org/2005/Atom">',
  '  <title>Recent Commits to winget-pkgs:master</title>',
  '  <entry>',
  '    <title>',
  '        New version: Anthropic.Claude version 18.35363.2 (#497428)',
  '    </title>',
  '  </entry>',
  '  <entry>',
  '    <title>',
  '        New version: Anthropic.Claude version 18.19841.1 (#495459)',
  '    </title>',
  '  </entry>',
  '  <entry>',
  '    <title>',
  '        New version: Anthropic.Claude version 6.28899.6 (#486085)',
  '    </title>',
  '  </entry>',
  '  <entry>',
  '    <title>',
  '        Add Anthropic.Claude version 4.23118.1 (#482111)',
  '    </title>',
  '  </entry>',
  '</feed>'
].join('\n')

test('从 commit Atom 源取版本号最大的那个', () => {
  assert.equal(parseClaudeVersions(ATOM), '18.35363.2')
  // 字典序会把 6 排在 18 后面，必须按数值逐段比
  const reversed = ATOM.replace('18.35363.2', '6.28899.6')
  assert.equal(parseClaudeVersions(reversed), '18.19841.1')
  assert.equal(parseClaudeVersions('<feed></feed>'), undefined)
  assert.equal(parseClaudeVersions(undefined), undefined)
})

test('清单里的 PackageFamilyName 用于核对安装渠道', () => {
  const yaml = [
    'PackageIdentifier: Anthropic.Claude',
    'Installers:',
    '- Architecture: x64',
    '  InstallerType: msix',
    '  PackageFamilyName: Claude_pzs8sxrjxfjjc'
  ].join('\n')
  assert.equal(parsePackageFamily(yaml), 'Claude_pzs8sxrjxfjjc')
  // 商店版是另一条渠道，族名不同
  assert.notEqual(parsePackageFamily(yaml), 'AnthropicPBC.Claude_fnn82j28hfe8t')
  assert.equal(parsePackageFamily('not a manifest'), undefined)
  assert.equal(parsePackageFamily(undefined), undefined)
})

/** 假 fetch：按 URL 片段返回预置响应，并记录调用次数（验证缓存真的生效） */
function fakeFetch(routes: Record<string, string>): {
  fetchImpl: typeof fetch
  calls: string[]
} {
  const calls: string[] = []
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString()
    calls.push(url)
    const hit = Object.entries(routes).find(([fragment]) => url.includes(fragment))
    if (!hit) return new Response('not found', { status: 404 })
    return new Response(hit[1], { status: 200 })
  }) as typeof fetch
  return { fetchImpl, calls }
}

const LISTING = ATOM
const MANIFEST = 'PackageVersion: 18.35363.2\n  PackageFamilyName: Claude_pzs8sxrjxfjjc\n'

test('Claude 版本源带出族名，且只请求一次（6 小时缓存）', async () => {
  resetVersionFeedCache()
  const { fetchImpl, calls } = fakeFetch({
    'Anthropic/Claude.atom': LISTING,
    'Anthropic.Claude.installer.yaml': MANIFEST
  })

  const first = await fetchLatestClaudeVersion(fetchImpl)
  assert.deepEqual(first, { version: '18.35363.2', packageFamily: 'Claude_pzs8sxrjxfjjc' })

  const second = await fetchLatestClaudeVersion(fetchImpl)
  assert.deepEqual(second, first)
  assert.equal(calls.length, 2, '第二次必须命中缓存，不能再打 GitHub')
})

test('清单读不到族名时不给版本：跨渠道比较会误报可更新', async () => {
  resetVersionFeedCache()
  const { fetchImpl } = fakeFetch({
    'Anthropic/Claude.atom': LISTING,
    'Anthropic.Claude.installer.yaml': 'PackageVersion: 18.35363.2\n'
  })
  assert.equal(await fetchLatestClaudeVersion(fetchImpl), undefined)
})

test('网络失败不抛错，返回 undefined', async () => {
  resetVersionFeedCache()
  const failing = (async () => {
    throw new Error('offline')
  }) as unknown as typeof fetch
  assert.equal(await fetchLatestClaudeVersion(failing), undefined)
  assert.equal(await fetchLatestClaudeCodeVersion(failing), undefined)
})

test('Claude Code 版本取自 npm registry', async () => {
  resetVersionFeedCache()
  const { fetchImpl } = fakeFetch({
    'registry.npmjs.org/@anthropic-ai/claude-code/latest': JSON.stringify({ version: '2.1.337' })
  })
  assert.deepEqual(await fetchLatestClaudeCodeVersion(fetchImpl), { version: '2.1.337' })
})

test('npm 返回异常体时不猜版本', async () => {
  resetVersionFeedCache()
  const { fetchImpl } = fakeFetch({
    'registry.npmjs.org/@anthropic-ai/claude-code/latest': JSON.stringify({ error: 'not found' })
  })
  assert.equal(await fetchLatestClaudeCodeVersion(fetchImpl), undefined)
})

test('总开关关掉后完全不发请求（单测与离线环境）', async () => {
  resetVersionFeedCache()
  setVersionFeedEnabled(false)
  const { fetchImpl, calls } = fakeFetch({ Anthropic: LISTING })
  try {
    assert.equal(await fetchLatestClaudeVersion(fetchImpl), undefined)
    assert.equal(await fetchLatestClaudeCodeVersion(fetchImpl), undefined)
    assert.equal(calls.length, 0)
  } finally {
    setVersionFeedEnabled(true)
  }
})

test('跨渠道版本不参与比较：直装版与商店版号段不同，比了就是假更新', () => {
  // 本机实测：直装 MSIX 是 Claude_pzs8sxrjxfjjc（4.23118.1），
  // 微软商店那只是 AnthropicPBC.Claude_fnn82j28hfe8t（18.57950.2.0），两条渠道
  assert.equal(
    matchesInstalledChannel('Claude_pzs8sxrjxfjjc', 'Claude_pzs8sxrjxfjjc'),
    true
  )
  assert.equal(
    matchesInstalledChannel('Claude_pzs8sxrjxfjjc', 'AnthropicPBC.Claude_fnn82j28hfe8t'),
    false
  )
  // 读不到族名（非 MSIX 安装、旧清单）时不拦：不能因为缺字段就永久关掉提示
  assert.equal(matchesInstalledChannel(undefined, 'Claude_pzs8sxrjxfjjc'), true)
  assert.equal(matchesInstalledChannel('Claude_pzs8sxrjxfjjc', undefined), true)
})

test('force 绕过 6 小时缓存，但 30 秒内不重复请求', async () => {
  resetVersionFeedCache()
  const { fetchImpl, calls } = fakeFetch({
    'Anthropic/Claude.atom': LISTING,
    'Anthropic.Claude.installer.yaml': MANIFEST
  })

  const realNow = Date.now
  let offset = 0
  Date.now = (): number => realNow() + offset
  try {
    await fetchLatestClaudeVersion(fetchImpl)
    assert.equal(calls.length, 2)

    // 刚查过就点「检查更新」：30 秒下限内不再打 GitHub（匿名额度只有 60 次/小时）
    await fetchLatestClaudeVersion(fetchImpl, true)
    assert.equal(calls.length, 2)

    // 过了 30 秒但还在 6 小时 TTL 内：force 必须真的重查
    offset += 60_000
    await fetchLatestClaudeVersion(fetchImpl, true)
    assert.equal(calls.length, 4)

    // 不带 force 时仍吃缓存
    await fetchLatestClaudeVersion(fetchImpl)
    assert.equal(calls.length, 4)
  } finally {
    Date.now = realNow
  }
})

test('四段版本号不被截断成三段', () => {
  const atom = 'New version: Anthropic.Claude version 18.35363.2.0 (#1)'
  assert.equal(parseClaudeVersions(atom), '18.35363.2.0')
  // 四段与三段混在一起时按数值逐段比，缺的段当 0
  const mixed = 'Anthropic.Claude version 18.35363.2 (#1)\nAnthropic.Claude version 18.35363.2.1 (#2)'
  assert.equal(parseClaudeVersions(mixed), '18.35363.2.1')
})
