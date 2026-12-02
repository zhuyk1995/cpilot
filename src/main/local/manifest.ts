import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { writeFileAtomic } from './atomic.ts'

export interface ManifestEntry {
  backupId: string
  targetId: string
  sourcePath: string
  /** created = true 时没有文件副本，sha256 为空 */
  sha256: string
  createdAt: string
  /** 备份目录绝对路径，revert 时直接定位原文件副本 */
  dir: string
  /**
   * 接入时该文件并不存在、由我们新建。
   * 卸载/恢复时应当把它删掉，否则会残留一份指向死密钥的配置。
   */
  created?: boolean
}

interface ManifestFile {
  version: 1
  entries: ManifestEntry[]
}

/**
 * 读取备份索引。
 * 文件不存在 → 空索引；内容损坏 → 直接抛错，不做补救性猜测（写盘协议第 1 条）。
 */
export async function readManifest(manifestPath: string): Promise<ManifestEntry[]> {
  let raw: string
  try {
    raw = await readFile(manifestPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }

  if (!raw.trim()) return []

  const parsed = JSON.parse(raw) as Partial<ManifestFile>
  return Array.isArray(parsed.entries) ? parsed.entries : []
}

export async function writeManifest(manifestPath: string, entries: ManifestEntry[]): Promise<void> {
  await mkdir(dirname(manifestPath), { recursive: true })
  const payload: ManifestFile = { version: 1, entries }
  await writeFileAtomic(manifestPath, `${JSON.stringify(payload, null, 2)}\n`)
}

export async function appendManifest(
  manifestPath: string,
  entry: ManifestEntry
): Promise<ManifestEntry[]> {
  const entries = await readManifest(manifestPath)
  entries.push(entry)
  await writeManifest(manifestPath, entries)
  return entries
}

/** 幂等判据：同一目标路径 + 同一内容哈希 → 复用已有备份，不再产生新备份 */
export async function findReusableBackup(
  manifestPath: string,
  sourcePath: string,
  sha256: string
): Promise<ManifestEntry | undefined> {
  const entries = await readManifest(manifestPath)

  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (entry.sourcePath === sourcePath && entry.sha256 === sha256) return entry
  }

  return undefined
}
