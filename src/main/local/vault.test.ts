import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  clearApiKey,
  isValidApiKey,
  keyHint,
  readApiKey,
  vaultStatus,
  writeApiKey,
  type VaultCipher
} from './vault.ts'

const cipher: VaultCipher = {
  encrypt: (plain) => Buffer.from(plain, 'utf8').toString('base64'),
  decrypt: (value) => Buffer.from(value, 'base64').toString('utf8')
}

const KEY = 'sk-1234567890abcdefABCDEF'

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-vault-'))
}

test('写入后可取出完整密钥，状态只暴露后 4 位', async () => {
  const dir = await sandbox()
  const status = await writeApiKey(dir, cipher, KEY)

  assert.equal(status.configured, true)
  assert.equal(status.hint, 'CDEF')
  assert.equal(await readApiKey(dir, cipher), KEY)
  assert.deepEqual(await vaultStatus(dir, cipher), {
    configured: true,
    hint: 'CDEF',
    updatedAt: status.updatedAt
  })

  await rm(dir, { recursive: true, force: true })
})

test('落盘内容不含明文密钥', async () => {
  const dir = await sandbox()
  await writeApiKey(dir, cipher, KEY)

  const raw = await readFile(join(dir, 'vault.bin'), 'utf8')
  assert.equal(raw.includes(KEY), false)
  assert.equal(raw.includes('1234567890abcdef'), false)

  await rm(dir, { recursive: true, force: true })
})

test('格式不合法的密钥直接拒绝', async () => {
  const dir = await sandbox()

  await assert.rejects(() => writeApiKey(dir, cipher, 'short'), /格式不正确/)
  await assert.rejects(() => writeApiKey(dir, cipher, 'sk-有中文的密钥'), /格式不正确/)

  assert.equal(await readApiKey(dir, cipher), null)

  await rm(dir, { recursive: true, force: true })
})

test('解密失败视为未配置，不抛错', async () => {
  const dir = await sandbox()
  await writeApiKey(dir, cipher, KEY)

  const broken: VaultCipher = {
    encrypt: cipher.encrypt,
    decrypt: () => {
      throw new Error('keychain changed')
    }
  }

  assert.equal(await readApiKey(dir, broken), null)
  assert.equal((await vaultStatus(dir, broken)).configured, false)

  await rm(dir, { recursive: true, force: true })
})

test('清除后回到未配置', async () => {
  const dir = await sandbox()
  await writeApiKey(dir, cipher, KEY)
  await clearApiKey(dir)

  assert.equal((await vaultStatus(dir, cipher)).configured, false)

  await rm(dir, { recursive: true, force: true })
})

test('格式校验与指纹取值', () => {
  assert.equal(isValidApiKey(KEY), true)
  assert.equal(isValidApiKey('sk-short'), false)
  assert.equal(isValidApiKey(''), false)
  assert.equal(keyHint('  sk-abcdefghijklmnop  '), 'mnop')
})
