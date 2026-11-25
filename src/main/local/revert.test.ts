import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createBackup } from './backup.ts'
import { revertBackup } from './revert.ts'

const ORIGINAL = '{\n  "env": {\n    "ANTHROPIC_BASE_URL": "https://old.test"\n  }\n}\n'
const MODIFIED = '{\n  "env": {\n    "ANTHROPIC_BASE_URL": "https://new.test"\n  }\n}\n'

function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-revert-'))
}

test('撤销后文件内容与备份哈希一致', async () => {
  const root = await sandbox()
  const userDataDir = join(root, 'userdata')
  const configPath = join(root, 'settings.json')

  await writeFile(configPath, ORIGINAL)
  const backup = await createBackup({ userDataDir, targetId: 'claude-code', sourcePath: configPath })

  await writeFile(configPath, MODIFIED)
  const result = await revertBackup({ userDataDir, backupId: backup.backupId })

  assert.equal(result.ok, true)
  const restored = await readFile(configPath, 'utf8')
  assert.equal(restored, ORIGINAL)
  assert.equal(hash(restored), backup.sha256)

  await rm(root, { recursive: true, force: true })
})

test('重复撤销是幂等的', async () => {
  const root = await sandbox()
  const userDataDir = join(root, 'userdata')
  const configPath = join(root, 'settings.json')

  await writeFile(configPath, ORIGINAL)
  const backup = await createBackup({ userDataDir, targetId: 'claude-code', sourcePath: configPath })
  await writeFile(configPath, MODIFIED)

  const first = await revertBackup({ userDataDir, backupId: backup.backupId })
  const second = await revertBackup({ userDataDir, backupId: backup.backupId })

  assert.equal(first.ok, true)
  assert.equal(first.alreadyRestored, undefined)
  assert.equal(second.ok, true)
  assert.equal(second.alreadyRestored, true)
  assert.equal(await readFile(configPath, 'utf8'), ORIGINAL)

  await rm(root, { recursive: true, force: true })
})

test('原文件被删除时按备份重建', async () => {
  const root = await sandbox()
  const userDataDir = join(root, 'userdata')
  const configPath = join(root, 'settings.json')

  await writeFile(configPath, ORIGINAL)
  const backup = await createBackup({ userDataDir, targetId: 'claude-code', sourcePath: configPath })

  await rm(configPath, { force: true })
  const result = await revertBackup({ userDataDir, backupId: backup.backupId })

  assert.equal(result.ok, true)
  assert.equal(await readFile(configPath, 'utf8'), ORIGINAL)

  await rm(root, { recursive: true, force: true })
})

test('备份 id 不存在时返回 NO_BACKUP', async () => {
  const root = await sandbox()
  const result = await revertBackup({ userDataDir: join(root, 'userdata'), backupId: 'nope' })

  assert.equal(result.ok, false)
  assert.equal(result.failure?.code, 'NO_BACKUP')

  await rm(root, { recursive: true, force: true })
})
