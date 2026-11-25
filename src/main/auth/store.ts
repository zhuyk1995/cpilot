import { readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from '../local/atomic.ts'
import type { TokenSet } from '../api/auth.ts'

/** 生产用 Electron safeStorage；测试注入假实现 */
export interface SecretCipher {
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

export interface StoredAuth extends TokenSet {
  issuer: string
  clientId: string
}

const FILE_NAME = 'auth.bin'

interface Envelope {
  version: 1
  payload: string
}

/**
 * 读取登录态。文件不存在或无法解密一律返回 null（等同未登录），
 * 不抛错——登录态损坏不应该让应用起不来。
 */
export async function readAuth(
  userDataDir: string,
  cipher: SecretCipher
): Promise<StoredAuth | null> {
  try {
    const raw = await readFile(join(userDataDir, FILE_NAME), 'utf8')
    const envelope = JSON.parse(raw) as Envelope
    if (envelope.version !== 1 || !envelope.payload) return null

    const plain = cipher.decrypt(envelope.payload)
    const parsed = JSON.parse(plain) as Partial<StoredAuth>
    if (!parsed.accessToken || !parsed.refreshToken || !parsed.expiresAt) return null

    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      idToken: parsed.idToken,
      expiresAt: parsed.expiresAt,
      scope: parsed.scope,
      issuer: parsed.issuer ?? '',
      clientId: parsed.clientId ?? ''
    }
  } catch {
    return null
  }
}

export async function writeAuth(
  userDataDir: string,
  cipher: SecretCipher,
  auth: StoredAuth
): Promise<void> {
  const envelope: Envelope = { version: 1, payload: cipher.encrypt(JSON.stringify(auth)) }
  await writeFileAtomic(join(userDataDir, FILE_NAME), `${JSON.stringify(envelope, null, 2)}\n`)
}

export async function clearAuth(userDataDir: string): Promise<void> {
  await unlink(join(userDataDir, FILE_NAME)).catch(() => undefined)
}
