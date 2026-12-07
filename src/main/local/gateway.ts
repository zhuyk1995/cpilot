import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GatewaySettings } from '../../shared/local'
import { writeFileAtomic } from './atomic.ts'
import { vaultStatus } from './vault.ts'
import type { SecretCipher } from '../auth/store'

/** 全局接入默认值：网关地址与默认模型落盘，密钥单独走 vault（系统加密） */
export interface StoredGateway {
  baseUrl: string
  model: string
}

const FILE_NAME = 'gateway.json'

/**
 * 平台推理网关：实测 `https://api.callfansai.com/v1/models` 无 key 时返回
 * 401 "No api key passed in"，确认端点存在。这里作为新装用户的默认地址，
 * 仍可用 CPILOT_GATEWAY_URL 覆盖（私有部署 / 运维换源）。
 */
export const DEFAULT_GATEWAY_URL = 'https://api.callfansai.com'

export function defaultGateway(): StoredGateway {
  return {
    baseUrl: process.env['CPILOT_GATEWAY_URL'] ?? DEFAULT_GATEWAY_URL,
    model: process.env['CPILOT_GATEWAY_MODEL'] ?? ''
  }
}

export async function readGateway(userDataDir: string): Promise<StoredGateway> {
  const path = join(userDataDir, FILE_NAME)
  if (!existsSync(path)) return defaultGateway()

  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as Partial<StoredGateway>
    const fallback = defaultGateway()
    return {
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : fallback.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : fallback.model
    }
  } catch {
    return defaultGateway()
  }
}

export async function writeGateway(
  userDataDir: string,
  patch: Partial<StoredGateway>
): Promise<StoredGateway> {
  const current = await readGateway(userDataDir)
  const next: StoredGateway = {
    baseUrl: (patch.baseUrl ?? current.baseUrl).trim(),
    model: (patch.model ?? current.model).trim()
  }
  await writeFileAtomic(join(userDataDir, FILE_NAME), `${JSON.stringify(next, null, 2)}\n`)
  return next
}

/** 给 UI 的完整状态：地址 + 模型 + 密钥尾号（密钥永不回传明文） */
export async function gatewaySettings(
  userDataDir: string,
  cipher: SecretCipher
): Promise<GatewaySettings> {
  const stored = await readGateway(userDataDir)
  const vault = await vaultStatus(userDataDir, cipher)
  return {
    baseUrl: stored.baseUrl,
    model: stored.model,
    keyTail: vault.configured ? vault.hint : undefined,
    hasKey: vault.configured,
    platformBaseUrl: defaultGateway().baseUrl
  }
}
