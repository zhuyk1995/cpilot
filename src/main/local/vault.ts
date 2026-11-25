import { readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'

/** 生产用 Electron safeStorage；测试注入假实现 */
export interface VaultCipher {
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

export interface VaultStatus {
  configured: boolean
  /** 密钥后 4 位，永不回传完整密钥 */
  hint?: string
  updatedAt?: string
}

const FILE_NAME = 'vault.bin'

interface Envelope {
  version: 1
  payload: string
  hint: string
  updatedAt: string
}

/** 平台 Key 形如 sk-xxx；这里只做最小校验，避免把明显错误的东西存进去 */
export function isValidApiKey(key: string): boolean {
  return /^[A-Za-z0-9_-]{16,}$/.test(key.trim())
}

export function keyHint(key: string): string {
  return key.trim().slice(-4)
}

async function readEnvelope(userDataDir: string): Promise<Envelope | null> {
  try {
    const raw = await readFile(join(userDataDir, FILE_NAME), 'utf8')
    const parsed = JSON.parse(raw) as Envelope
    if (parsed.version !== 1 || !parsed.payload || !parsed.hint) return null
    return parsed
  } catch {
    return null
  }
}

export async function readApiKey(
  userDataDir: string,
  cipher: VaultCipher
): Promise<string | null> {
  const envelope = await readEnvelope(userDataDir)
  if (!envelope) return null

  try {
    const key = cipher.decrypt(envelope.payload)
    return key || null
  } catch {
    // 系统密钥库变更后可能解不开：视为未配置，让用户重新粘贴
    return null
  }
}

export async function vaultStatus(
  userDataDir: string,
  cipher: VaultCipher
): Promise<VaultStatus> {
  const envelope = await readEnvelope(userDataDir)
  if (!envelope) return { configured: false }

  const key = await readApiKey(userDataDir, cipher)
  if (!key) return { configured: false }

  return { configured: true, hint: envelope.hint, updatedAt: envelope.updatedAt }
}

export async function writeApiKey(
  userDataDir: string,
  cipher: VaultCipher,
  key: string
): Promise<VaultStatus> {
  const trimmed = key.trim()
  if (!isValidApiKey(trimmed)) {
    throw new Error('密钥格式不正确：应为一串不含空格的字母数字（至少 16 位）')
  }

  const envelope: Envelope = {
    version: 1,
    payload: cipher.encrypt(trimmed),
    hint: keyHint(trimmed),
    updatedAt: new Date().toISOString()
  }
  await writeFileAtomic(join(userDataDir, FILE_NAME), `${JSON.stringify(envelope, null, 2)}\n`)

  return { configured: true, hint: envelope.hint, updatedAt: envelope.updatedAt }
}

export async function clearApiKey(userDataDir: string): Promise<void> {
  await unlink(join(userDataDir, FILE_NAME)).catch(() => undefined)
}
