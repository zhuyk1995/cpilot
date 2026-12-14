import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateLegacyUserData } from './userdata-migration.ts'

test('改名迁移：旧 CPilot 目录复制到 Onekit，旧目录保留', async () => {
  const root = await mkdtemp(join(tmpdir(), 'onekit-migrate-'))
  try {
    const legacy = join(root, 'CPilot')
    await mkdir(join(legacy, 'logs'), { recursive: true })
    await writeFile(join(legacy, 'vault.bin'), 'sealed-key')
    await writeFile(join(legacy, 'logs', 'app.log'), 'line')
    await mkdir(join(legacy, 'Cache'), { recursive: true })
    await writeFile(join(legacy, 'Cache', 'data_0'), 'locked')

    const messages: string[] = []
    const from = migrateLegacyUserData(root, (message) => messages.push(message))

    assert.equal(from, legacy)
    assert.equal(await readFile(join(root, 'Onekit', 'vault.bin'), 'utf8'), 'sealed-key')
    assert.equal(await readFile(join(root, 'Onekit', 'logs', 'app.log'), 'utf8'), 'line')
    assert.equal(existsSync(join(root, 'Onekit', 'Cache')), false, 'Cache 这类易锁目录不该复制')
    assert.equal(await readFile(join(legacy, 'vault.bin'), 'utf8'), 'sealed-key', '旧目录不能被移走')
    assert.deepEqual(messages, ['userData migrated'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('改名迁移：目标已有文件时不覆盖，只补缺并落标记', async () => {
  const root = await mkdtemp(join(tmpdir(), 'onekit-migrate-skip-'))
  try {
    assert.equal(migrateLegacyUserData(root), undefined, '没有旧目录时不动作')

    await mkdir(join(root, 'CPilot'), { recursive: true })
    await writeFile(join(root, 'CPilot', 'vault.bin'), 'old')
    await writeFile(join(root, 'CPilot', 'prefs.json'), '{}')
    await mkdir(join(root, 'Onekit'), { recursive: true })
    await writeFile(join(root, 'Onekit', 'vault.bin'), 'current')

    assert.equal(migrateLegacyUserData(root), join(root, 'CPilot'))
    assert.equal(await readFile(join(root, 'Onekit', 'vault.bin'), 'utf8'), 'current', '已存在的文件不能被旧数据覆盖')
    assert.equal(await readFile(join(root, 'Onekit', 'prefs.json'), 'utf8'), '{}', '缺的文件要补上')
    assert.equal(existsSync(join(root, 'Onekit', '.onekit-migrated')), true)
    assert.equal(migrateLegacyUserData(root), undefined, '迁移完成后不再重复执行')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
