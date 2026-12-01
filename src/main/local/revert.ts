import { createHash } from 'node:crypto'
import { mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'
import { readManifest } from './manifest.ts'
import { layoutFor } from './paths.ts'

export type RevertErrorCode = 'NO_BACKUP' | 'CORRUPT_BACKUP' | 'VERIFY_FAILED' | 'IO_FAILED'

export interface RevertFailure {
  code: RevertErrorCode
  message: string
}

export interface RevertResult {
  ok: boolean
  restoredPath?: string
  /** true 表示当前文件已与备份一致，本次没有实际写入（幂等） */
  alreadyRestored?: boolean
  failure?: RevertFailure
}

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

/**
 * 按备份 id 撤销：把备份副本写回原路径。
 * 幂等：文件已与备份一致时不重复写入。
 */
export async function revertBackup(options: {
  userDataDir: string
  backupId: string
}): Promise<RevertResult> {
  const layout = layoutFor(options.userDataDir)
  const entries = await readManifest(layout.manifestPath)
  const entry = entries.find((item) => item.backupId === options.backupId)

  if (!entry) {
    return { ok: false, failure: { code: 'NO_BACKUP', message: `找不到备份 ${options.backupId}` } }
  }

  // 接入时新建的文件：恢复 = 删掉它（幂等，已经不存在也算成功）
  if (entry.created) {
    try {
      await unlink(entry.sourcePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        return { ok: false, failure: { code: 'IO_FAILED', message: String(error) } }
      }
    }
    return { ok: true, restoredPath: entry.sourcePath }
  }

  let backupBuffer: Buffer
  let originalName: string
  try {
    const meta = JSON.parse(await readFile(join(entry.dir, 'meta.json'), 'utf8')) as {
      originalName: string
    }
    originalName = meta.originalName
    backupBuffer = await readFile(join(entry.dir, originalName))
  } catch (error) {
    return { ok: false, failure: { code: 'CORRUPT_BACKUP', message: String(error) } }
  }

  // 备份自身先验哈希，避免把损坏的副本写回去
  if (sha256(backupBuffer) !== entry.sha256) {
    return {
      ok: false,
      failure: { code: 'CORRUPT_BACKUP', message: '备份内容哈希与索引不一致' }
    }
  }

  try {
    const current = await readFile(entry.sourcePath)
    if (sha256(current) === entry.sha256) {
      return { ok: true, restoredPath: entry.sourcePath, alreadyRestored: true }
    }
  } catch {
    // 文件不存在（被删除/从未创建）→ 继续按备份重建
  }

  try {
    await mkdir(dirname(entry.sourcePath), { recursive: true })
    await writeFileAtomic(entry.sourcePath, backupBuffer.toString('utf8'))
  } catch (error) {
    return { ok: false, failure: { code: 'IO_FAILED', message: String(error) } }
  }

  const written = await readFile(entry.sourcePath)
  if (sha256(written) !== entry.sha256) {
    return {
      ok: false,
      failure: { code: 'VERIFY_FAILED', message: '还原后哈希与备份不一致' }
    }
  }

  return { ok: true, restoredPath: entry.sourcePath }
}
