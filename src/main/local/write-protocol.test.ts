import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'
import { createBackup } from './backup.ts'
import { readManifest } from './manifest.ts'
import { layoutFor } from './paths.ts'

/** 每个用例一个独立影子目录，绝不触碰真实 ~/.claude（风险 R2） */
async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-test-'))
}

async function seedSource(userDataDir: string, content: string): Promise<string> {
  const sourceDir = join(userDataDir, 'cfg')
  await mkdir(sourceDir, { recursive: true })
  const sourcePath = join(sourceDir, 'settings.json')
  await writeFile(sourcePath, content)
  return sourcePath
}

test('同一文件连写 3 次只产生 1 份有效备份', async () => {
  const userDataDir = await sandbox()
  const sourcePath = await seedSource(userDataDir, '{"env":{"A":"1"}}\n')

  const first = await createBackup({ userDataDir, targetId: 'claude', sourcePath })
  const second = await createBackup({ userDataDir, targetId: 'claude', sourcePath })
  const third = await createBackup({ userDataDir, targetId: 'claude', sourcePath })

  assert.equal(first.reused, false)
  assert.equal(second.reused, true)
  assert.equal(third.reused, true)
  assert.equal(second.backupId, first.backupId)
  assert.equal(third.backupId, first.backupId)

  const layout = layoutFor(userDataDir)
  assert.equal((await readdir(layout.backupsRoot)).length, 1)
  assert.equal((await readManifest(layout.manifestPath)).length, 1)

  await rm(userDataDir, { recursive: true, force: true })
})

test('文件内容变化后产生新的备份', async () => {
  const userDataDir = await sandbox()
  const sourcePath = await seedSource(userDataDir, '{"env":{"A":"1"}}\n')

  const first = await createBackup({ userDataDir, targetId: 'claude', sourcePath })
  await writeFile(sourcePath, '{"env":{"A":"2"}}\n')
  const second = await createBackup({ userDataDir, targetId: 'claude', sourcePath })

  assert.notEqual(second.backupId, first.backupId)
  assert.equal(second.reused, false)

  const layout = layoutFor(userDataDir)
  assert.equal((await readdir(layout.backupsRoot)).length, 2)
  assert.equal((await readManifest(layout.manifestPath)).length, 2)

  await rm(userDataDir, { recursive: true, force: true })
})

test('备份目录内保留原文件副本与 meta.json', async () => {
  const userDataDir = await sandbox()
  const sourcePath = await seedSource(userDataDir, '{"env":{"A":"1"}}\n')

  const result = await createBackup({
    userDataDir,
    targetId: 'claude',
    sourcePath,
    managedKeys: { ANTHROPIC_BASE_URL: 'https://example.test' }
  })

  const files = await readdir(result.dir)
  assert.deepEqual(files.sort(), ['meta.json', 'settings.json'])
  assert.equal(await readFile(join(result.dir, 'settings.json'), 'utf8'), '{"env":{"A":"1"}}\n')

  const meta = JSON.parse(await readFile(join(result.dir, 'meta.json'), 'utf8')) as {
    sha256: string
    managedKeys: Record<string, string>
    sourcePath: string
  }
  assert.equal(meta.sha256, result.sha256)
  assert.deepEqual(meta.managedKeys, { ANTHROPIC_BASE_URL: 'https://example.test' })
  assert.equal(meta.sourcePath, sourcePath)

  await rm(userDataDir, { recursive: true, force: true })
})

test('原子写入成功后不留临时文件', async () => {
  const dir = await sandbox()
  const target = join(dir, 'settings.json')

  await writeFileAtomic(target, 'v1')
  await writeFileAtomic(target, 'v2')

  assert.equal(await readFile(target, 'utf8'), 'v2')
  assert.deepEqual(await readdir(dir), ['settings.json'])

  await rm(dir, { recursive: true, force: true })
})

test('目标目录不存在时原子写入失败，不产生半截文件', async () => {
  const dir = await sandbox()
  const target = join(dir, 'missing-dir', 'settings.json')

  await assert.rejects(() => writeFileAtomic(target, 'x'))
  assert.deepEqual(await readdir(dir), [])

  await rm(dir, { recursive: true, force: true })
})

test('manifest 损坏时显式报错，不做补救性猜测', async () => {
  const userDataDir = await sandbox()
  const layout = layoutFor(userDataDir)
  await mkdir(layout.backupsRoot, { recursive: true })
  await writeFile(layout.manifestPath, '{ this is not json')

  await assert.rejects(() => readManifest(layout.manifestPath))

  await rm(userDataDir, { recursive: true, force: true })
})
