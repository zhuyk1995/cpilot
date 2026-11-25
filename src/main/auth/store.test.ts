import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clearAuth, readAuth, writeAuth, type SecretCipher } from './store.ts'

/** 假加密：只做 base64，用于验证"落盘内容不是明文" */
const cipher: SecretCipher = {
  encrypt: (plain) => Buffer.from(plain, 'utf8').toString('base64'),
  decrypt: (value) => Buffer.from(value, 'base64').toString('utf8')
}

const AUTH = {
  accessToken: 'at-secret',
  refreshToken: 'rt-secret',
  idToken: 'idt',
  expiresAt: 1_800_000_000_000,
  scope: 'openid',
  issuer: 'https://sso.example.test/realms/consumer',
  clientId: 'fast-sso-consumer'
}

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-auth-'))
}

test('写入后可读回完整令牌', async () => {
  const dir = await sandbox()
  await writeAuth(dir, cipher, AUTH)

  const restored = await readAuth(dir, cipher)
  assert.deepEqual(restored, AUTH)

  await rm(dir, { recursive: true, force: true })
})

test('落盘内容不含明文令牌', async () => {
  const dir = await sandbox()
  await writeAuth(dir, cipher, AUTH)

  const raw = await readFile(join(dir, 'auth.bin'), 'utf8')
  assert.equal(raw.includes('at-secret'), false)
  assert.equal(raw.includes('rt-secret'), false)

  await rm(dir, { recursive: true, force: true })
})

test('文件不存在返回 null（等同未登录）', async () => {
  const dir = await sandbox()
  assert.equal(await readAuth(dir, cipher), null)
  await rm(dir, { recursive: true, force: true })
})

test('密文损坏或无法解密时返回 null，不抛错', async () => {
  const dir = await sandbox()
  await writeFile(join(dir, 'auth.bin'), JSON.stringify({ version: 1, payload: '!!!not-base64!!!' }))

  assert.equal(await readAuth(dir, { encrypt: cipher.encrypt, decrypt: () => { throw new Error('bad') } }), null)

  await rm(dir, { recursive: true, force: true })
})

test('clearAuth 后回到未登录', async () => {
  const dir = await sandbox()
  await writeAuth(dir, cipher, AUTH)
  await clearAuth(dir)

  assert.equal(await readAuth(dir, cipher), null)

  await rm(dir, { recursive: true, force: true })
})
