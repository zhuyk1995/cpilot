/**
 * 更新编排：检查 → 下载 → 拉起安装器。
 *
 * 设计取舍：
 *   - 不做静默全自动更新：Windows 未签名包会被 SmartScreen 拦，macOS 未签名根本没法替换 .app，
 *     所以走「应用内下载完整安装包 + 拉起官方安装器（NSIS / dmg）」，用户始终看得见装的是什么；
 *   - 检查结果与已下载文件都留在内存，进程重启后重新检查，避免脏缓存导致「装回旧版」；
 *   - 并发保护：启动检查、定时检查、用户点「检查更新」可能撞一起，只保留一个在飞。
 */

import { join } from 'node:path'
import { errorText } from '../../shared/errors.ts'
import {
  isNewerVersion,
  type DownloadProgress,
  type DownloadResult,
  type InstallResult,
  type UpdateAsset,
  type UpdateCheckResult,
  type UpdateRelease
} from '../../shared/update.ts'
import { downloadToFile } from './download.ts'
import { fetchLatestRelease, pickAsset, type FeedConfig } from './feed.ts'

export interface UpdaterOptions {
  currentVersion: string
  platform: NodeJS.Platform
  arch: string
  /** 安装包落盘目录 */
  downloadDir: string
  config: FeedConfig
  logger: (line: string) => void
  /** 后台检查发现新版本时回调（用于通知渲染进程/托盘） */
  onAvailable?: (result: UpdateCheckResult) => void
  /** 下载进度回调 */
  onProgress?: (progress: DownloadProgress) => void
  /**
   * 拉起安装器（平台相关实现由 electron 层注入，方便这里单测）。
   * Windows：启动 NSIS 安装器并让应用退出；macOS：打开 dmg。
   */
  launchInstaller: (installerPath: string) => Promise<InstallResult>
  /** 打开 Release 页面 */
  openExternal: (url: string) => Promise<void>
}

export interface Updater {
  check: (force?: boolean) => Promise<UpdateCheckResult>
  download: () => Promise<DownloadResult>
  install: () => Promise<InstallResult>
  openPage: () => Promise<void>
  lastResult: () => UpdateCheckResult | null
  startAutoCheck: (input: { initialDelayMs?: number; intervalMs?: number }) => () => void
}

interface Downloaded {
  version: string
  path: string
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_')
}

export function createUpdater(options: UpdaterOptions): Updater {
  const { platform, arch, config } = options
  let lastResult: UpdateCheckResult | null = null
  let inFlight: Promise<UpdateCheckResult> | null = null
  let downloading: Promise<DownloadResult> | null = null
  let downloaded: Downloaded | null = null
  /**
   * 检查间隔拉到分钟级以后，同一条结论会被反复算出来：
   * 「已是最新」每 3 分钟写一行日志、同一个新版本每 3 分钟推一次通知，
   * 日志会被冲掉、托盘菜单会被反复重建。这里记住上一次的结论，只在结论变化时才动作。
   */
  let lastLoggedKey = ''
  let lastNotifiedVersion = ''

  async function runCheck(): Promise<UpdateCheckResult> {
    const feed = await fetchLatestRelease(config)
    const checkedAt = Date.now()

    if (!feed.ok || !feed.release) {
      const failed: UpdateCheckResult = {
        ok: false,
        code: feed.code,
        message: feed.message,
        current: options.currentVersion,
        checkedAt,
        hasUpdate: false
      }
      lastResult = failed
      // 同样的失败不重复刷日志（断网时每 3 分钟一条会把有效日志冲掉），结论变化才记
      const failedKey = `fail:${feed.code ?? 'unknown'}`
      if (failedKey !== lastLoggedKey) {
        lastLoggedKey = failedKey
        options.logger(`update check failed: ${feed.code ?? 'unknown'} ${feed.message ?? ''}`.trim())
      }
      return failed
    }

    const release: UpdateRelease = feed.release
    const newer = isNewerVersion(release.version, options.currentVersion)
    const asset = newer ? pickAsset(release.assets, platform, arch) : undefined
    /**
     * 只有「版本更新」且「本机拿得到包」才算可更新。
     *
     * 早先只看版本号：清单只有 win32 资产时，macOS 上照样 hasUpdate=true，
     * 标题栏挂出「新版本 0.1.6」、托盘也加一条，点开弹窗按钮却是禁用的，
     * 提示「这个新版本没有适合本机的安装包」——用户以为能升，实际永远升不了。
     * 没有本机包就是「本机没有更新」，缺包的事实留在 code 里给日志与诊断用。
     */
    const hasUpdate = newer && Boolean(asset)
    const missingAsset = newer && !asset

    const result: UpdateCheckResult = {
      ok: true,
      code: missingAsset ? 'update_asset_missing' : undefined,
      message: missingAsset ? errorText('update_asset_missing') : undefined,
      current: options.currentVersion,
      checkedAt,
      release,
      hasUpdate,
      asset
    }
    lastResult = result
    if (hasUpdate && asset) {
      downloaded = downloaded?.version === release.version ? downloaded : null
    }

    const okKey = `ok:${release.version}:${hasUpdate}:${asset?.name ?? '-'}`
    if (okKey !== lastLoggedKey) {
      lastLoggedKey = okKey
      options.logger(
        `update check ok: current=${result.current} latest=${release.version} hasUpdate=${hasUpdate} asset=${asset?.name ?? '-'}${result.code ? ` code=${result.code}` : ''}`
      )
    }

    // 同一个版本只通知一次：用户点了「稍后」，不该每 3 分钟再弹回来
    if (hasUpdate && release.version !== lastNotifiedVersion) {
      lastNotifiedVersion = release.version
      options.onAvailable?.(result)
    }
    return result
  }

  function check(force = false): Promise<UpdateCheckResult> {
    if (!force && lastResult && Date.now() - lastResult.checkedAt < 60_000) {
      return Promise.resolve(lastResult)
    }
    if (inFlight) return inFlight
    inFlight = runCheck().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  function download(): Promise<DownloadResult> {
    if (downloading) return downloading
    const result = lastResult
    const asset: UpdateAsset | undefined = result?.asset
    if (!result?.hasUpdate || !result.release || !asset) {
      return Promise.resolve({
        ok: false,
        code: 'update_asset_missing',
        message: errorText('update_asset_missing')
      })
    }
    if (downloaded?.version === result.release.version) {
      return Promise.resolve({ ok: true, path: downloaded.path })
    }

    const version = result.release.version
    const destPath = join(options.downloadDir, sanitizeFileName(asset.name))
    const headers: Record<string, string> = {}
    // 直连 Gitee 私有库下载附件需要令牌；走平台代理时由代理负责
    if (!config.manifestUrl && config.token) headers.Authorization = `token ${config.token}`

    downloading = downloadToFile({
      url: asset.url,
      destPath,
      expectedSize: asset.size,
      expectedSha256: asset.sha256,
      headers,
      onProgress: (received, total) => {
        const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
        options.onProgress?.({
          version,
          received,
          total,
          percent,
          phase: percent >= 100 ? 'verifying' : 'downloading'
        })
      }
    }).then((outcome) => {
      if (!outcome.ok) {
        options.onProgress?.({
          version,
          received: 0,
          total: asset.size,
          percent: 0,
          phase: 'failed',
          code: outcome.code,
          message: outcome.message
        })
        options.logger(`update download failed: ${outcome.code ?? 'unknown'} ${outcome.message ?? ''}`)
        return { ok: false, message: outcome.message, code: outcome.code, detail: outcome.detail }
      }
      downloaded = { version, path: outcome.path! }
      options.onProgress?.({
        version,
        received: asset.size,
        total: asset.size,
        percent: 100,
        phase: 'ready'
      })
      options.logger(`update downloaded: ${outcome.path} sha256=${outcome.sha256?.slice(0, 12)}`)
      return { ok: true, path: outcome.path }
    })

    return downloading.finally(() => {
      downloading = null
    })
  }

  async function install(): Promise<InstallResult> {
    if (!downloaded) {
      return { ok: false, code: 'installer_not_ready', message: errorText('installer_not_ready') }
    }
    options.logger(`update install: ${downloaded.path}`)
    return options.launchInstaller(downloaded.path)
  }

  async function openPage(): Promise<void> {
    const url = lastResult?.release?.pageUrl
    if (url) await options.openExternal(url)
  }

  function startAutoCheck(input: { initialDelayMs?: number; intervalMs?: number }): () => void {
    const initialDelayMs = input.initialDelayMs ?? 20_000
    const intervalMs = input.intervalMs ?? 6 * 60 * 60_000
    const first = setTimeout(() => {
      void check(true)
    }, initialDelayMs)
    const timer = setInterval(() => {
      void check(true)
    }, intervalMs)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }

  return {
    check,
    download,
    install,
    openPage,
    lastResult: () => lastResult,
    startAutoCheck
  }
}
