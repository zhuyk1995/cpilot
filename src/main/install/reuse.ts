/**
 * 已下载文件的复用与校验。
 *
 * 为什么要单独一层：安装包动辄几十 MB，用户点了「下载安装」失败一次，
 * 下次就不该重头再拉；但缓存里可能是一个下到一半的包，也可能是一次 416
 * （本地文件已经完整，服务器拒绝 Range）——必须由摘要决定能不能直接装。
 */
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { stat, unlink } from 'node:fs/promises'

export function sha256Of(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export interface ReuseInput {
  path: string
  /** 清单里的期望摘要；没有摘要时无法确认内容，只能删掉重下 */
  sha256?: string
}

export interface ReuseResult {
  reused: boolean
  /** 可复用的字节数；reused=false 时为 0 */
  size: number
}

/**
 * 判断缓存里的安装包能不能直接用。
 * - 文件不存在：返回 false，不改动任何东西；
 * - 摘要一致：返回 true + 文件大小；
 * - 摘要不一致 / 没有摘要：删掉这个文件再返回 false，避免下一次 Range 请求撞 416。
 *
 * 官网「latest」直链不公布摘要（DeepSeek），那类条目本来就没有 sha256，
 * 于是每次点击都会重新下载；换来的是绝不把半截包交给安装器。
 */
export async function reuseDownloadedFile(input: ReuseInput): Promise<ReuseResult> {
  if (!existsSync(input.path)) return { reused: false, size: 0 }

  if (!input.sha256) {
    await unlink(input.path).catch(() => undefined)
    return { reused: false, size: 0 }
  }

  const actual = await sha256Of(input.path).catch(() => '')
  if (actual.toLowerCase() !== input.sha256.toLowerCase()) {
    await unlink(input.path).catch(() => undefined)
    return { reused: false, size: 0 }
  }

  const size = (await stat(input.path)).size
  return { reused: true, size }
}
