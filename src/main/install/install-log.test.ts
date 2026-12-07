import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendInstallLog,
  installLogPath,
  readInstallLog,
  successRate,
  type InstallLogEntry
} from './install-log.ts'

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-install-log-'))
}

const entry = (overrides: Partial<InstallLogEntry> = {}): InstallLogEntry => ({
  at: '2026-12-07T05:00:00.000Z',
  app: 'loop',
  phase: 'done',
  result: 'ok',
  ...overrides
})

test('appendInstallLog：写入后可读回，字段完整', async () => {
  const dir = await tempDir()
  await appendInstallLog(dir, entry({ bytes: 48_234_567, durationMs: 8200 }))
  const entries = await readInstallLog(dir)
  assert.equal(entries.length, 1)
  assert.deepEqual(entries[0], {
    at: '2026-12-07T05:00:00.000Z',
    app: 'loop',
    phase: 'done',
    result: 'ok',
    bytes: 48_234_567,
    durationMs: 8200
  })
})

test('appendInstallLog：追加而不是覆盖，读回是最新在前', async () => {
  const dir = await tempDir()
  await appendInstallLog(dir, entry({ at: '2026-12-07T05:00:00.000Z', app: 'a' }))
  await appendInstallLog(dir, entry({ at: '2026-12-07T06:00:00.000Z', app: 'b' }))
  const entries = await readInstallLog(dir)
  assert.deepEqual(
    entries.map((item) => item.app),
    ['b', 'a']
  )
})

test('appendInstallLog：失败记录带错误码', async () => {
  const dir = await tempDir()
  await appendInstallLog(
    dir,
    entry({ app: 'claude', phase: 'error', result: 'failed', code: 'disk_full' })
  )
  const entries = await readInstallLog(dir)
  assert.equal(entries[0]?.code, 'disk_full')
  assert.equal(entries[0]?.result, 'failed')
})

test('readInstallLog：文件不存在时返回空数组，不抛错', async () => {
  const dir = await tempDir()
  assert.deepEqual(await readInstallLog(dir), [])
})

test('readInstallLog：坏行跳过，好行照读', async () => {
  const dir = await tempDir()
  await appendInstallLog(dir, entry({ app: 'good-1' }))
  // 模拟追加写留下的半行
  await writeFile(installLogPath(dir), '{"at":"2026-12-07T07:00:00.000Z","app":"good-2","phas\n', {
    flag: 'a'
  })
  await appendInstallLog(dir, entry({ app: 'good-3' }))
  const entries = await readInstallLog(dir)
  assert.deepEqual(
    entries.map((item) => item.app),
    ['good-3', 'good-1']
  )
})

test('readInstallLog：limit 生效', async () => {
  const dir = await tempDir()
  for (let index = 0; index < 5; index += 1) {
    await appendInstallLog(dir, entry({ app: `app-${index}` }))
  }
  assert.equal((await readInstallLog(dir, 2)).length, 2)
})

test('readInstallLog：缺关键字段的行被丢弃', async () => {
  const dir = await tempDir()
  await writeFile(installLogPath(dir), '{"phase":"done"}\n{"app":"x"}\n')
  assert.deepEqual(await readInstallLog(dir), [])
})

test('successRate：空记录不给结论', () => {
  assert.equal(successRate([]), undefined)
})

test('successRate：按条数算', () => {
  assert.equal(
    successRate([
      entry({ result: 'ok' }),
      entry({ result: 'ok' }),
      entry({ result: 'failed' })
    ]),
    2 / 3
  )
})

test('appendInstallLog：目录不存在时自动创建', async () => {
  const dir = join(await tempDir(), 'nested', 'deeper')
  await appendInstallLog(dir, entry())
  const raw = await readFile(installLogPath(dir), 'utf8')
  assert.match(raw, /"app":"loop"/)
})
