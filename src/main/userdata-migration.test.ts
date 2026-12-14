import assert from 'node:assert/strict'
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

    const messages: string[] = []
    const from = migrateLegacyUserData(root, (message) => messages.push(message))

    assert.equal(from, legacy)
    assert.equal(await readFile(join(root, 'Onekit', 'vault.bin'), 'utf8'), 'sealed-key')
    assert.equal(await readFile(join(root, 'Onekit', 'logs', 'app.log'), 'utf8'), 'line')
    assert.equal(await readFile(join(legacy, 'vault.bin'), 'utf8'), 'sealed-key', '旧目录不能被移走')
    assert.deepEqual(messages, ['userData migrated'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('改名迁移：目标已存在或没有旧目录时不动文件', async () => {
  const root = await mkdtemp(join(tmpdir(), 'onekit-migrate-skip-'))
  try {
    assert.equal(migrateLegacyUserData(root), undefined)

    await mkdir(join(root, 'CPilot'), { recursive: true })
    await writeFile(join(root, 'CPilot', 'vault.bin'), 'old')
    await mkdir(join(root, 'Onekit'), { recursive: true })
    await writeFile(join(root, 'Onekit', 'vault.bin'), 'current')

    assert.equal(migrateLegacyUserData(root), undefined)
    assert.equal(await readFile(join(root, 'Onekit', 'vault.bin'), 'utf8'), 'current')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
