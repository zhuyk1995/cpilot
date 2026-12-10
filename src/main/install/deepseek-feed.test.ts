import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  fetchLatestDeepseekVersion,
  formatPeProductVersion,
  parsePeLayout,
  readPeProductVersion,
  resetDeepseekFeedCache,
  setDeepseekFeedEnabled
} from './deepseek-feed.ts'

/**
 * 用本机的 node.exe 当真实样本：它是标准 PE 文件，Windows 自己读出来是
 * `process.versions.node`。这比手搓字节强——手搓只能验证「我以为的格式」，
 * 拿真实镜像才能验证解析器与 Windows 的理解一致。
 *
 * 关键点：它的 `.rsrc` 在 91MB 处，固定取前 2MB 会读不到。
 * 这条用例因此同时锁住「两段式取字节」的必要性。
 */
const NODE_EXE = process.execPath
const NODE_VERSION = process.versions.node

test('从真实 PE 镜像读出 ProductVersion，与 Windows 一致', () => {
  const parsed = readPeProductVersion(readFileSync(NODE_EXE))
  assert.ok(parsed, '真实 node.exe 必须能读出 ProductVersion')
  // Windows 的 ProductVersion 至少三段，node.exe 的固定信息与 process.versions.node
  // 在前三段上一致（第四段恒为 0，被裁掉）
  const numbers = (version: string): number[] => version.split('.').map(Number)
  assert.deepEqual(numbers(parsed).slice(0, 3), numbers(NODE_VERSION).slice(0, 3))
  assert.ok(numbers(parsed).length >= 3, `至少三段，实际 ${parsed}`)
})

test('四个段的版本号只裁末尾的 0，前三段永远保留', () => {
  // CI 上的 node.exe 固定信息是 24.23.0.0，Windows 读出来是 24.23.0；
  // 曾经裁到两段得到 24.23，与本机版本号对不上，更新提示永远不亮
  const pack = (a: number, b: number, c: number, d: number): [number, number] => [
    ((a << 16) | b) >>> 0,
    ((c << 16) | d) >>> 0
  ]
  assert.equal(formatPeProductVersion(...pack(24, 23, 0, 0)), '24.23.0')
  assert.equal(formatPeProductVersion(...pack(10, 0, 26100, 9949)), '10.0.26100.9949')
  assert.equal(formatPeProductVersion(...pack(0, 2, 2, 0)), '0.2.2')
  assert.equal(formatPeProductVersion(...pack(1, 2, 0, 0)), '1.2.0')
  assert.equal(formatPeProductVersion(...pack(0, 0, 0, 0)), '0.0.0')
})


test('资源段位置按节表解析，不靠固定窗口', () => {
  const layout = parsePeLayout(readFileSync(NODE_EXE))
  assert.ok(layout)
  // 真实镜像的资源段远在 2MB 之后——固定窗口取不到，必须按节表定位
  assert.ok((layout?.resourceSectionOffset ?? 0) > 2 * 1024 * 1024)
  assert.ok((layout?.resourceSectionSize ?? 0) > 0)
  assert.ok((layout?.versionOffset ?? 0) >= (layout?.resourceSectionOffset ?? 0))
})

test('只给前 8KB 时能定位资源段，但读不到版本', () => {
  const head = readFileSync(NODE_EXE).subarray(0, 8192)
  const layout = parsePeLayout(head)
  assert.ok(layout, '节表在文件开头，8KB 足够定位资源段')
  // 缓冲区没覆盖到资源，版本偏移只能是 undefined（调用方据此再取一段）
  assert.equal(layout?.versionOffset, undefined)
  assert.equal(readPeProductVersion(head), undefined)
})

test('不是 PE 文件时一律返回 undefined，不抛错', () => {
  assert.equal(parsePeLayout(Buffer.from('not a pe file')), undefined)
  assert.equal(readPeProductVersion(Buffer.alloc(0)), undefined)
  assert.equal(readPeProductVersion(Buffer.alloc(64)), undefined)
  // 伪造 MZ 但 PE 偏移越界
  const fake = Buffer.alloc(128)
  fake.writeUInt32LE(0xffff, 0x3c)
  assert.equal(parsePeLayout(fake), undefined)
})

/** 假 fetch：按请求的 range 头返回预置字节，并记录请求 */
function fakeRangeFetch(bytes: Buffer): { fetchImpl: typeof fetch; ranges: string[] } {
  const ranges: string[] = []
  const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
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
  return { fetchImpl, ranges }
}

test('两段式取字节：第二段必须从 0 开始，否则解析器拿不到节表', async () => {
  resetDeepseekFeedCache()
  const bytes = readFileSync(NODE_EXE).subarray(0, 95 * 1024 * 1024)
  const { fetchImpl, ranges } = fakeRangeFetch(bytes)

  const release = await fetchLatestDeepseekVersion(
    { platform: 'win32', arch: 'x64' },
    'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe',
    fetchImpl
  )

  assert.deepEqual(release, { version: NODE_VERSION })
  assert.equal(ranges.length, 2)
  // 两段都从 0 起：第二段是「前缀」，不是中间片段
  assert.ok(ranges.every((range) => range.startsWith('bytes=0-')))
})

test('服务器不支持 Range 时放弃，不下载整个安装包', async () => {
  resetDeepseekFeedCache()
  const fetchImpl = (async () => new Response('', { status: 200 })) as typeof fetch
  const release = await fetchLatestDeepseekVersion(
    { platform: 'win32', arch: 'x64' },
    'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe',
    fetchImpl
  )
  assert.equal(release, undefined)
})

test('macOS 不查：dmg 是压缩镜像，读不到版本号就不该假比较', async () => {
  resetDeepseekFeedCache()
  let calls = 0
  const fetchImpl = (async () => {
    calls += 1
    return new Response('', { status: 206 })
  }) as typeof fetch
  const release = await fetchLatestDeepseekVersion(
    { platform: 'darwin', arch: 'arm64' },
    'https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg',
    fetchImpl
  )
  assert.equal(release, undefined)
  assert.equal(calls, 0)
})

test('没有直链时不发请求', async () => {
  resetDeepseekFeedCache()
  let calls = 0
  const fetchImpl = (async () => {
    calls += 1
    return new Response('', { status: 206 })
  }) as typeof fetch
  assert.equal(
    await fetchLatestDeepseekVersion({ platform: 'win32', arch: 'x64' }, undefined, fetchImpl),
    undefined
  )
  assert.equal(calls, 0)
})

test('结果缓存：同一地址只查一次', async () => {
  resetDeepseekFeedCache()
  const bytes = readFileSync(NODE_EXE).subarray(0, 95 * 1024 * 1024)
  const { fetchImpl, ranges } = fakeRangeFetch(bytes)

  const url = 'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe'
  await fetchLatestDeepseekVersion({ platform: 'win32', arch: 'x64' }, url, fetchImpl)
  const afterFirst = ranges.length
  await fetchLatestDeepseekVersion({ platform: 'win32', arch: 'x64' }, url, fetchImpl)
  assert.equal(ranges.length, afterFirst, '第二次必须命中缓存')
})

test('总开关关掉后完全不发请求', async () => {
  resetDeepseekFeedCache()
  setDeepseekFeedEnabled(false)
  let calls = 0
  const fetchImpl = (async () => {
    calls += 1
    return new Response('', { status: 206 })
  }) as typeof fetch
  try {
    assert.equal(
      await fetchLatestDeepseekVersion(
        { platform: 'win32', arch: 'x64' },
        'https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe',
        fetchImpl
      ),
      undefined
    )
    assert.equal(calls, 0)
  } finally {
    setDeepseekFeedEnabled(true)
  }
})
