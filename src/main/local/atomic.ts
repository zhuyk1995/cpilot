import { randomBytes } from 'node:crypto'
import { open, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

export interface AtomicWriteOptions {
  /** 默认 0600：目标文件多含密钥，不允许组/其他用户可读 */
  mode?: number
}

/**
 * 同目录临时文件 → fsync → rename 原子替换。
 * 断电或进程被杀时，原文件保持完整，最坏只是留下一个 .tmp 残片。
 */
export async function writeFileAtomic(
  filePath: string,
  content: string,
  options: AtomicWriteOptions = {}
): Promise<string> {
  const mode = options.mode ?? 0o600
  const dir = dirname(filePath)
  const tmpPath = join(dir, `.${basename(filePath)}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`)

  const handle = await open(tmpPath, 'w', mode)
  try {
    await handle.writeFile(content, 'utf8')
    // 先落盘再改名，否则 rename 之后仍可能因缓存丢失留下空文件
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await rename(tmpPath, filePath)
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined)
    throw error
  }

  return filePath
}
