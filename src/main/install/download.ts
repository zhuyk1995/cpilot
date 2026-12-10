/**
 * 安装包下载：断点续传 + 进度事件 + 长度校验。
 *
 * 单独成模块（不依赖 electron）是为了能单测「下载被截断」这类只在真实网络里
 * 出现、但后果很重的情况：没有摘要的条目（官网 latest 直链）只能靠长度兜底，
 * 连接中途断掉时 pipeline 会正常结束，不比对长度就会把一个半截包装进系统。
 */
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, stat, unlink } from 'node:fs/promises'
import * as http from 'node:http'
import * as https from 'node:https'
import { dirname } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { AppInstallProgress, LocalTargetId } from '../../shared/local'

export type ProgressHandler = (progress: AppInstallProgress) => void

export interface DownloadResult {
  path: string
  received: number
}

/** 下载被截断：长度与响应头不符，文件已删除 */
export interface IncompleteDownloadError extends Error {
  code: 'installer_incomplete'
}

function incompleteDownload(): IncompleteDownloadError {
  return Object.assign(new Error('安装包下载不完整'), { code: 'installer_incomplete' as const })
}

export function emit(
  onProgress: ProgressHandler | undefined,
  targetId: LocalTargetId,
  patch: Partial<AppInstallProgress> & { phase: AppInstallProgress['phase'] }
): void {
  if (!onProgress) return
  onProgress({
    targetId,
    received: 0,
    total: 0,
    percent: 0,
    bytesPerSecond: 0,
    ...patch
  })
}

/** 单次重定向跟随；调用方负责递归 */
function requestOnce(
  url: string,
  headers: Record<string, string>
): Promise<{ status: number; stream: http.IncomingMessage; location?: string }> {
  const client = url.startsWith('https:') ? https : http
  return new Promise((resolve, reject) => {
    const request = client.get(url, { headers }, (response) => {
      const status = response.statusCode ?? 0
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume()
        resolve({ status, stream: response, location: response.headers.location })
        return
      }
      if (status >= 400 && status !== 416) {
        response.resume()
        // 4xx/5xx 是「服务器拒绝」，与「网络断开」要分开：前者重试也没用，
        // 后者才是「检查网络」。统一成 install_failed 会让用户一直点重试。
        reject(
          Object.assign(new Error(`下载失败：HTTP ${status}`), {
            code: status >= 500 ? 'server_error' : 'installer_download_failed'
          })
        )
        return
      }
      resolve({ status, stream: response })
    })
    request.on('error', (error) => {
      // 连接阶段就失败（DNS、拒绝、超时）：这是网络问题，不是安装失败。
      // 不归类的话界面只说「安装没有完成」，用户不知道该去查网络。
      reject(Object.assign(error, { code: classifyNetworkError(error) }))
    })
    request.setTimeout(30_000, () =>
      request.destroy(Object.assign(new Error('下载超时'), { code: 'timeout' }))
    )
  })
}

/**
 * 把底层 socket 错误归到统一的错误码。
 *
 * `error.code` 是 Node 自己挂的字符串（ECONNRESET / ENOTFOUND …），
 * 这里只读一个字段，用 `in` 收窄即可，不必为它定义 schema。
 */
function classifyNetworkError(error: Error): 'network' | 'timeout' | 'installer_download_failed' {
  if (!('code' in error)) return 'installer_download_failed'
  const code = error.code
  if (typeof code !== 'string') return 'installer_download_failed'
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') return 'timeout'
  if (/^(E(NOTFOUND|CONNREFUSED|CONNRESET|HOSTUNREACH|NETUNREACH|PIPE)|UND_ERR)/.test(code)) {
    return 'network'
  }
  return 'installer_download_failed'
}

export async function downloadFile(
  url: string,
  targetPath: string,
  onProgress: ProgressHandler | undefined,
  targetId: LocalTargetId,
  totalHint = 0,
  redirects = 0
): Promise<DownloadResult> {
  if (redirects > 5) throw new Error('重定向次数过多')

  /**
   * 先报一次「正在连接」再发请求。
   *
   * 以前只在收到第一个字节后才 emit：DNS 解析、TLS 握手、GitHub 跳转
   * 加起来可能十几秒，这段时间界面只有一个「进行中」标签、没有进度行，
   * 用户看到的就是「点了没反应」。
   */
  if (redirects === 0) {
    emit(onProgress, targetId, {
      phase: 'download',
      received: 0,
      total: 0,
      percent: 0,
      bytesPerSecond: 0,
      message: '正在连接下载服务器'
    })
  }

  const existing = existsSync(targetPath) ? (await stat(targetPath)).size : 0
  const headers: Record<string, string> = { 'user-agent': 'CPilot-Installer' }
  if (existing > 0) headers['range'] = `bytes=${existing}-`

  const { status, stream, location } = await requestOnce(url, headers)
  if (location) {
    return downloadFile(
      new URL(location, url).toString(),
      targetPath,
      onProgress,
      targetId,
      totalHint,
      redirects + 1
    )
  }

  // 416：本地文件已经不短于远端（上次其实下完了）。继续当失败会让用户永远装不上，
  // 直接交给 sha256 校验判断是否可用；不匹配时由调用方删掉重下。
  if (status === 416 && existing > 0) {
    stream.resume()
    emit(onProgress, targetId, {
      phase: 'download',
      received: existing,
      total: existing,
      percent: 100,
      bytesPerSecond: 0
    })
    return { path: targetPath, received: existing }
  }

  const resumed = status === 206 && existing > 0
  const length = Number(stream.headers['content-length'] ?? 0)
  const total = totalHint || (resumed ? existing + length : length)

  await mkdir(dirname(targetPath), { recursive: true })

  const sink = createWriteStream(targetPath, { flags: resumed ? 'a' : 'w' })

  let received = resumed ? existing : 0
  let lastTick = Date.now()
  let lastBytes = received

  /** 只做计量与进度，不碰流控——流控交给 pipeline */
  const metered = new Transform({
    transform(chunk, _encoding, callback) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
      received += buffer.length
      const now = Date.now()
      if (now - lastTick >= 200) {
        const speed = ((received - lastBytes) * 1000) / (now - lastTick)
        lastTick = now
        lastBytes = received
        emit(onProgress, targetId, {
          phase: 'download',
          received,
          total,
          percent: total ? Math.min(99, Math.floor((received / total) * 100)) : 0,
          bytesPerSecond: speed,
          message: total ? undefined : '安装包大小未知，正在接收'
        })
      }
      callback(null, buffer)
    }
  })

  try {
    // 以前手写 'data' + write/drain：写流出错时没有 error 监听，
    // 会以「Cannot write after a stream was destroyed」冒到主进程弹框；
    // 而且每次 write 返回 false 都挂一个 drain 监听，长下载里会累积。
    await pipeline(stream, metered, sink)
  } catch (error) {
    // 半截包留着会让下次「复用」拿到坏文件，直接删掉重来
    await unlink(targetPath).catch(() => undefined)
    // 知道总长却没下满：断线（ECONNRESET）与「提前正常结束」是同一件事，
    // 统一报「下载不完整」，让界面给出「重新下载」而不是看不懂的底层错误
    if (total > 0 && received !== total) throw incompleteDownload()
    throw error
  }

  // 没有摘要的条目（官网 latest 直链）只能靠长度兜底
  if (total > 0 && received !== total) {
    await unlink(targetPath).catch(() => undefined)
    throw incompleteDownload()
  }

  emit(onProgress, targetId, {
    phase: 'download',
    received,
    total: total || received,
    percent: 100,
    bytesPerSecond: 0
  })
  return { path: targetPath, received }
}
