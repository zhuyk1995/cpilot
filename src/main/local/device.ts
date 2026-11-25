import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'

export class DeviceIdError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeviceIdError'
  }
}

export interface DeviceIdentity {
  /** 完整 UUID v4，隐私条款中「设备编号」即此值 */
  id: string
  /** 去掉连字符后的前 6 位，用于密钥命名 */
  short: string
  createdAt: string
}

const FILE_NAME = 'device.json'
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface DeviceFile {
  version: 1
  id: string
  createdAt: string
}

function shortOf(id: string): string {
  return id.replace(/-/g, '').slice(0, 6)
}

/**
 * 读取或首次生成本机设备编号。
 * 一旦生成不可变更：后端密钥名里带着它的前 6 位，隐私条款也承诺保留到申请删除为止。
 * 文件损坏时直接报错，不静默重建（静默重建会让历史密钥对不上）。
 */
export async function getOrCreateDeviceId(userDataDir: string): Promise<DeviceIdentity> {
  const filePath = join(userDataDir, FILE_NAME)

  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<DeviceFile>
    if (!parsed.id || !UUID_V4.test(parsed.id)) {
      throw new DeviceIdError(`设备编号文件损坏：${filePath}`)
    }
    return { id: parsed.id, short: shortOf(parsed.id), createdAt: parsed.createdAt ?? '' }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (error instanceof DeviceIdError) throw error
    if (code !== 'ENOENT') throw new DeviceIdError(`读取设备编号失败：${String(error)}`)
  }

  const identity: DeviceIdentity = {
    id: randomUUID(),
    short: '',
    createdAt: new Date().toISOString()
  }
  identity.short = shortOf(identity.id)

  const payload: DeviceFile = { version: 1, id: identity.id, createdAt: identity.createdAt }
  await writeFileAtomic(filePath, `${JSON.stringify(payload, null, 2)}\n`)

  return identity
}

/** 密钥命名：CPilot · <应用> · <设备名> · <设备指纹前 6 位> */
export function buildKeyName(
  product: string,
  appLabel: string,
  deviceName: string,
  identity: DeviceIdentity
): string {
  return `${product} · ${appLabel} · ${deviceName} · ${identity.short}`
}
