import { statfs } from 'node:fs/promises'
import { dirname } from 'node:path'

/** 向上最多找这么多层：路径再深也没必要继续爬 */
const MAX_WALK = 8

/**
 * 目录所在卷的可用字节数。
 *
 * statfs 对「还不存在的目录」直接 ENOENT——新机器第一次安装时 downloads/ 就是不存在，
 * 于是预检拿不到数字、按「未知」放行，恰好在最需要它的时候失效。
 * 逐级向上找第一个存在的父目录：同一个卷，可用空间相同。
 * 全部失败返回 undefined，调用方据此放行（预检不能自己变成闸门）。
 */
export async function availableBytes(dir: string): Promise<number | undefined> {
  let current = dir
  for (let depth = 0; depth < MAX_WALK; depth += 1) {
    try {
      const info = await statfs(current)
      return info.bavail * info.bsize
    } catch {
      const parent = dirname(current)
      if (parent === current) return undefined
      current = parent
    }
  }
  return undefined
}
