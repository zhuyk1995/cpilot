import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'
import {
  appendManifest,
  findReusableBackup,
  readManifest,
  type ManifestEntry
} from './manifest.ts'
import { layoutFor } from './paths.ts'

export interface CreateBackupInput {
  /** Electron app.getPath('userData')；测试时传影子目录 */
  userDataDir: string
  targetId: string
  sourcePath: string
  /** 受管键快照，便于 revert 时判断该撤哪些键 */
  managedKeys?: Record<string, string>
}

export interface BackupResult {
  backupId: string
  dir: string
  sha256: string
  /** true 表示命中已有备份，没有新建目录 */
  reused: boolean
}

export interface BackupMeta {
  backupId: string
  targetId: string
  sourcePath: string
  originalName: string
  sha256: string
  size: number
  createdAt: string
  managedKeys: Record<string, string>
}

/** Windows 文件名不能含冒号，ISO 时间戳需要转义 */
function stamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-')
}

/**
 * 记录「这个配置文件是接入时新建的」。
 * 没有原文件可备份，但恢复时必须知道该删掉它（否则残留受管键）。
 */
export async function recordCreatedFile(input: {
  userDataDir: string
  targetId: string
  sourcePath: string
}): Promise<void> {
  const layout = layoutFor(input.userDataDir)
  const entries = await readManifest(layout.manifestPath)
  if (entries.some((entry) => entry.created && entry.sourcePath === input.sourcePath)) return

  const createdAt = new Date().toISOString()
  await appendManifest(layout.manifestPath, {
    backupId: `created-${stamp(new Date())}-${input.targetId}`,
    targetId: input.targetId,
    sourcePath: input.sourcePath,
    sha256: '',
    createdAt,
    dir: '',
    created: true
  })
}

export async function createBackup(input: CreateBackupInput): Promise<BackupResult> {
  const layout = layoutFor(input.userDataDir)
  const content = await readFile(input.sourcePath)
  const sha256 = createHash('sha256').update(content).digest('hex')

  const reusable = await findReusableBackup(layout.manifestPath, input.sourcePath, sha256)
  if (reusable) {
    return { backupId: reusable.backupId, dir: reusable.dir, sha256, reused: true }
  }

  const createdAt = new Date().toISOString()
  const baseId = `${stamp(new Date())}-${input.targetId}`
  // 同一秒内可能产生多份备份，用内容哈希前 6 位避免目录撞名
  const backupId = existsSync(join(layout.backupsRoot, baseId))
    ? `${baseId}-${sha256.slice(0, 6)}`
    : baseId
  const dir = join(layout.backupsRoot, backupId)

  await mkdir(dir, { recursive: true })

  const originalName = basename(input.sourcePath)
  await copyFile(input.sourcePath, join(dir, originalName))

  const info = await stat(input.sourcePath)
  const meta: BackupMeta = {
    backupId,
    targetId: input.targetId,
    sourcePath: input.sourcePath,
    originalName,
    sha256,
    size: info.size,
    createdAt,
    managedKeys: input.managedKeys ?? {}
  }
  await writeFileAtomic(join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`)

  const entry: ManifestEntry = {
    backupId,
    targetId: input.targetId,
    sourcePath: input.sourcePath,
    sha256,
    createdAt,
    dir
  }
  await appendManifest(layout.manifestPath, entry)

  return { backupId, dir, sha256, reused: false }
}
