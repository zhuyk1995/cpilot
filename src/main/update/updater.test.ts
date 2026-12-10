import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createUpdater, type UpdaterOptions } from './index.ts'

const payload = Buffer.from('z'.repeat(32 * 1024))

async function withFeed(
  version: string,
  run: (baseUrl: string) => Promise<void>,
  sha256?: string
): Promise<void> {
  let base = ''
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/pkg.exe')) {
      res.writeHead(200, { 'content-length': String(payload.length) })
      res.end(payload)
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        version,
        notes: 'test',
        assets: [
          {
            name: 'CPilot-Setup-x64.exe',
            url: `${base}/pkg.exe`,
            size: payload.length,
            platform: 'win32',
            ...(sha256 ? { sha256 } : {})
          }
        ]
      })
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  base = `http://127.0.0.1:${port}`
  try {
    await run(base)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

async function makeUpdater(
  baseUrl: string,
  overrides: Partial<UpdaterOptions> = {}
): Promise<{ updater: ReturnType<typeof createUpdater>; dir: string; launched: string[] }> {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-updater-'))
  const launched: string[] = []
  const updater = createUpdater({
    currentVersion: '0.1.0-dev.202611260937.b75d920',
    platform: 'win32',
    arch: 'x64',
    downloadDir: dir,
    config: { apiBase: 'https://gitee.com/api/v5', owner: 'x', repo: 'y', manifestUrl: `${baseUrl}/latest.json` },
    logger: () => undefined,
    launchInstaller: async (path) => {
      launched.push(path)
      return { ok: true, message: 'spawned' }
    },
    openExternal: async () => undefined,
    ...overrides
  })
  return { updater, dir, launched }
}

test('完整链路：检查到新版本 → 下载 → 拉起安装器', async () => {
  await withFeed('9.9.9', async (baseUrl) => {
    const { updater, dir, launched } = await makeUpdater(baseUrl)
    try {
      const checked = await updater.check(true)
      assert.equal(checked.ok, true)
      assert.equal(checked.hasUpdate, true)
      assert.equal(checked.release?.version, '9.9.9')
      assert.equal(checked.asset?.name, 'CPilot-Setup-x64.exe')

      const downloaded = await updater.download()
      assert.equal(downloaded.ok, true)
      const written = await readFile(downloaded.path!)
      assert.equal(written.length, payload.length)

      const installed = await updater.install()
      assert.equal(installed.ok, true)
      assert.deepEqual(launched, [downloaded.path])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('清单带 sha256 且内容匹配：下载通过（明文 HTTP 下的防篡改依据）', async () => {
  const sha = createHash('sha256').update(payload).digest('hex')
  await withFeed(
    '9.9.9',
    async (baseUrl) => {
      const { updater, dir } = await makeUpdater(baseUrl)
      try {
        await updater.check(true)
        const downloaded = await updater.download()
        assert.equal(downloaded.ok, true)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
    sha
  )
})

test('清单 sha256 与文件不符：下载判失败并清理', async () => {
  await withFeed(
    '9.9.9',
    async (baseUrl) => {
      const { updater, dir } = await makeUpdater(baseUrl)
      try {
        await updater.check(true)
        const downloaded = await updater.download()
        assert.equal(downloaded.ok, false)
        assert.equal(downloaded.code, 'installer_verify_failed')
        assert.match(downloaded.message ?? '', /重新下载/)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
    'deadbeefdeadbeef'
  )
})

test('线上版本更旧：不提示更新，也不允许下载', async () => {
  await withFeed('0.0.1', async (baseUrl) => {
    const { updater, dir } = await makeUpdater(baseUrl)
    try {
      const checked = await updater.check(true)
      assert.equal(checked.ok, true)
      assert.equal(checked.hasUpdate, false)
      assert.equal(checked.asset, undefined)

      const downloaded = await updater.download()
      assert.equal(downloaded.ok, false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('60 秒内重复检查复用缓存，force 会重新请求', async () => {
  let hits = 0
  const server = createServer((req, res) => {
    hits += 1
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ version: '1.0.0', assets: [] }))
    void req
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  const { updater, dir } = await makeUpdater(`http://127.0.0.1:${port}`)
  try {
    await updater.check()
    await updater.check()
    assert.equal(hits, 1)
    await updater.check(true)
    assert.equal(hits, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('新版本没有本机安装包时不算可更新（mac 拿到只有 exe 的清单）', async () => {
  await withFeed('9.9.9', async (baseUrl) => {
    // 清单里只有 CPilot-Setup-x64.exe（platform: win32），模拟线上只有 Windows 资产
    const notified: string[] = []
    const { updater, dir } = await makeUpdater(baseUrl, {
      platform: 'darwin',
      arch: 'arm64',
      onAvailable: (result) => notified.push(result.release?.version ?? '')
    })
    try {
      const checked = await updater.check(true)
      assert.equal(checked.ok, true)
      // 版本确实更新了，但本机拿不到包：不能报「可更新」
      assert.equal(checked.hasUpdate, false, 'mac 上不能因为清单只有 exe 就报可更新')
      assert.equal(checked.code, 'update_asset_missing')
      assert.equal(checked.asset, undefined)
      assert.deepEqual(notified, [], '没有本机包时不该推「发现新版本」')
      const downloaded = await updater.download()
      assert.equal(downloaded.ok, false)
      assert.equal(downloaded.code, 'update_asset_missing')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('同一个新版本只通知一次：三分钟一轮不会把弹窗反复推回来', async () => {
  await withFeed('9.9.9', async (baseUrl) => {
    const notified: string[] = []
    const { updater, dir } = await makeUpdater(baseUrl, {
      onAvailable: (result) => notified.push(result.release?.version ?? '')
    })
    try {
      await updater.check(true)
      await updater.check(true)
      await updater.check(true)
      assert.deepEqual(notified, ['9.9.9'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('已是最新时不重复写日志：高频轮询不会把有效日志冲掉', async () => {
  await withFeed('0.1.0', async (baseUrl) => {
    const lines: string[] = []
    const { updater, dir } = await makeUpdater(baseUrl, {
      currentVersion: '1.0.0',
      logger: (line) => lines.push(line)
    })
    try {
      await updater.check(true)
      await updater.check(true)
      await updater.check(true)
      assert.equal(lines.filter((line) => line.startsWith('update check ok')).length, 1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
