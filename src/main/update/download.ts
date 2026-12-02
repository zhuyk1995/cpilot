/**
 * 安装包下载：流式写盘 + 进度回调 + 完整性校验。
 *
 * 约定：
 *   - 先写 `<name>.part`，校验通过再原子改名，中途失败不会留下半个安装包被误点开；
 *   - 大小不一致即判失败（清单里的 size 能挡住被截断的响应）；
 *   - 摘要只在调用方提供期望值时才校验；
 *   - **超时按「停滞」算，不按总时长算**：自家 HFS 这类带宽可能只有几十 KB/s，
 *     118MB 要跑一个多小时，用总时长超时会让慢网用户永远装不上；只要还在出字节就继续等。
 */

import { createHash } from 'node:crypto'
import { createWriteStream, mkdirSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { UpdateErrorCode } from '../../shared/update'

export interface DownloadOptions {
  url: string
  destPath: string
  /** 期望字节数；0 表示未知 */
  expectedSize?: number
  /** 期望 sha256（十六进制，忽略大小写）；不传则只做大小校验 */
  expectedSha256?: string
  headers?: Record<string, string>
  /** 进度回调；内部已按 5% 或 250ms 节流 */
  onProgress?: (received: number, total: number) => void
  /** 建立连接的超时（毫秒），默认 20s */
  connectTimeoutMs?: number
  /** 停滞超时：连续这么久没有新字节就放弃，默认 60s */
  idleTimeoutMs?: number
  /** 兜底总时长，默认 3 小时，避免断点反复重试卡死 */
  maxDurationMs?: number
  fetchImpl?: typeof fetch
}

export interface DownloadOutcome {
  ok: boolean
  path?: string
  sha256?: string
  code?: UpdateErrorCode
  message?: string
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(0)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${bytes} B`
}

export async function downloadToFile(options: DownloadOptions): Promise<DownloadOutcome> {
  const doFetch = options.fetchImpl ?? fetch
  const connectTimeoutMs = options.connectTimeoutMs ?? 20_000
  const idleTimeoutMs = options.idleTimeoutMs ?? 60_000
  const maxDurationMs = options.maxDurationMs ?? 3 * 60 * 60_000
  const total = Math.max(0, options.expectedSize ?? 0)
  const controller = new AbortController()
  let idleTimer: NodeJS.Timeout | undefined
  let stalled = false
  let hardStopped = false
  const bumpIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      stalled = true
      controller.abort()
    }, idleTimeoutMs)
  }
  const hardStop = setTimeout(() => {
    hardStopped = true
    controller.abort()
  }, maxDurationMs)
  const clearTimers = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    clearTimeout(hardStop)
  }
  // 连接阶段用独立计时，避免服务端迟迟不回响应时干等 idleTimeoutMs
  const connectTimer = setTimeout(() => controller.abort(), connectTimeoutMs)

  let response: Response
  try {
    response = await doFetch(options.url, {
      method: 'GET',
      headers: options.headers,
      redirect: 'follow',
      signal: controller.signal
    })
  } catch (error) {
    clearTimers()
    clearTimeout(connectTimer)
    const timedOut = error instanceof Error && /abort|timeout/i.test(error.message)
    return {
      ok: false,
      code: timedOut ? 'timeout' : 'network',
      message: timedOut ? '连不上下载服务器（连接超时）' : '下载失败，请检查网络'
    }
  }
  clearTimeout(connectTimer)
  if (!response.ok || !response.body) clearTimers()

  if (!response.ok || !response.body) {
    const status = response.status
    const code: UpdateErrorCode =
      status === 401 || status === 403
        ? 'unauthorized'
        : status === 404
          ? 'not_found'
          : status === 429
            ? 'rate_limited'
            : 'network'
    return { ok: false, code, message: '下载失败，请检查网络后重试' }
  }

  // 服务器实际返回的字节数优先于清单里的声明值
  const declared = Number(response.headers.get('content-length') ?? 0)
  const expected = total > 0 ? total : Number.isFinite(declared) ? declared : 0

  mkdirSync(dirname(options.destPath), { recursive: true })
  const partPath = `${options.destPath}.part`
  await rm(partPath, { force: true })

  const hash = createHash('sha256')
  let received = 0
  bumpIdle()
  let lastEmit = 0
  let lastPercent = -1
  const emit = (): void => {
    if (!options.onProgress) return
    const now = Date.now()
    const percent = expected > 0 ? Math.min(99, Math.floor((received / expected) * 100)) : 0
    if (now - lastEmit < 250 && percent === lastPercent) return
    lastEmit = now
    lastPercent = percent
    options.onProgress(received, expected)
  }

  try {
    const source = Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0])
    const metered = new Transform({
      transform(chunk, _encoding, callback) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
        received += buffer.byteLength
        hash.update(buffer)
        bumpIdle()
        emit()
        callback(null, buffer)
      }
    })

    /**
     * 以前是手写 for-await + write/drain，有两个坑：
     *   1. 写流没挂 error 监听，磁盘写失败（被安全软件锁、空间不足、路径被删）
     *      会以未捕获异常冒到主进程，弹「A JavaScript error occurred in the main process」；
     *   2. 流若被销毁，`once('drain')` 永远不会触发，下载会静默卡死。
     * pipeline 会在任一端出错时销毁两端并把错误抛到这里，两个问题一起解决。
     */
    await pipeline(source, metered, createWriteStream(partPath))

    clearTimers()
    options.onProgress?.(received, expected)

    if (expected > 0 && received !== expected) {
      await rm(partPath, { force: true })
      return {
        ok: false,
        code: 'network',
        message: `安装包不完整（${formatBytes(received)} / ${formatBytes(expected)}），请重试`
      }
    }

    const digest = hash.digest('hex')
    if (options.expectedSha256 && digest.toLowerCase() !== options.expectedSha256.toLowerCase()) {
      await rm(partPath, { force: true })
      return { ok: false, code: 'feed_invalid', message: '安装包校验失败，请重新下载' }
    }

    await rm(options.destPath, { force: true })
    await rename(partPath, options.destPath)
    return { ok: true, path: options.destPath, sha256: digest }
  } catch (error) {
    clearTimers()
    await rm(partPath, { force: true }).catch(() => undefined)
    if (stalled) {
      return { ok: false, code: 'timeout', message: '下载停滞（长时间没有数据），请重试' }
    }
    if (hardStopped) {
      return { ok: false, code: 'timeout', message: '下载超时（超过最长等待时间），请重试' }
    }
    return {
      ok: false,
      code: 'network',
      message: error instanceof Error ? `下载中断：${error.message}` : '下载中断'
    }
  }
}
