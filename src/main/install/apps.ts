import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app, shell } from 'electron'
import type {
  InstallerInfo,
  InstallOutcome,
  LocalTargetId,
  UninstallOutcome
} from '../../shared/local'
import { findTarget, isOfficialDownloadFor } from '../local/targets'
import { errorText, normalizeErrorCode, type ErrorCode } from '../../shared/errors.ts'
import { evaluateDisk, formatGB } from '../../shared/disk.ts'
import { loadInstallers, type InstallerEntry } from './manifest.ts'
import { availableBytes } from './disk-space.ts'
import { currentEnv, installerKind } from './platform.ts'
import { downloadFile, emit, type ProgressHandler } from './download.ts'
import { reuseDownloadedFile, sha256Of } from './reuse.ts'

/**
 * 应用安装包来源。
 *
 * 五个应用（含 DeepSeek 与 Loop 桌面客户端）都走同一套安装链路：
 *   1. CPILOT_APPS_MANIFEST 指向的 JSON（URL 或本地路径）——运维换包不用重新发版
 *   2. 安装目录里的 build/apps.json
 *   3. 代码内置兜底（只有官方页面信息，没有直链）
 *
 * DeepSeek 的下载直链只认官方渠道，第三方打包站 / 网盘镜像一律拒绝，
 * 不做任何形式的中间下载器。
 *
 * 有直链就走真实下载：断点续传 + 进度事件 + sha256 校验。
 * 没有直链时明确告诉用户「安装包准备中」，绝不把用户丢到外部下载页自己找。
 */
export type { InstallerEntry } from './manifest.ts'
export { installerInfo, loadInstallers } from './manifest.ts'

const inflight = new Map<LocalTargetId, Promise<InstallOutcome>>()

/**
 * 安装前磁盘预检。
 *
 * 只看下载目录所在的卷：安装包先落这里，解压也在同一卷。
 * 拿不到数字（老旧文件系统、权限受限）时放行——预检是优化，不能自己变成闸门。
 */
async function checkDiskSpace(
  dir: string,
  sizeHint: string | undefined
): Promise<{ ok: boolean; required: number; available?: number; estimated: boolean }> {
  return evaluateDisk(await availableBytes(dir), sizeHint)
}

async function runInstaller(path: string, args: string[]): Promise<InstallOutcome> {
  const name = basename(path).toLowerCase()
  const kind = installerKind(name)

  // macOS 的 dmg：挂载镜像并打开窗口，由用户拖到「应用程序」。
  // 不做自动拷贝——同名覆盖、应用正在运行、权限不足这几种情况在真机上
  // 很难给出可靠提示，交给 Finder 处理更稳。与 Windows 上「安装程序已启动，
  // 请按提示完成安装」是同一套语义。
  if (kind === 'dmg') {
    const opened = await new Promise<string | null>((resolve) => {
      const child = spawn('open', [path], { stdio: 'ignore' })
      child.on('error', (error) => resolve(error.message))
      child.on('exit', (code) => resolve(code === 0 ? null : '安装镜像没有打开'))
    })
    return opened
      ? { ok: false, code: 'open_failed' as const, message: errorText('open_failed'), detail: opened, path, launched: false }
      : {
          ok: true,
          message: '已打开安装镜像，请把应用拖到「应用程序」文件夹',
          path,
          launched: true
        }
  }

  // pkg：标准安装器，需要管理员授权。osascript 弹系统授权框，
  // 用户取消时退出码非 0，按失败处理而不是假装装好了。
  if (kind === 'pkg') {
    const quoted = path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const script = `do shell script "installer -pkg " & quoted form of "${quoted}" & " -target /" with administrator privileges`
    const failure = await new Promise<string | null>((resolve) => {
      const child = spawn('osascript', ['-e', script], { stdio: 'ignore' })
      child.on('error', (error) => resolve(error.message))
      child.on('exit', (code) => resolve(code === 0 ? null : '安装没有完成（可能取消了授权）'))
    })
    return failure
      ? { ok: false, code: 'install_failed' as const, message: errorText('install_failed'), detail: failure, path, launched: false }
      : { ok: true, message: '安装完成', path, launched: false }
  }

  if (kind === 'msix') {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Add-AppxPackage -Path '${path.replace(/'/g, "''")}'`
        ],
        { windowsHide: true }
      )
      child.on('error', reject)
      child.on('exit', (code) =>
        code === 0 ? resolve() : reject(new Error('安装没有完成，请稍后重试'))
      )
    })
    return { ok: true, message: '安装包已安装完成', path, launched: false }
  }

  if (kind === 'exe') {
    spawn(path, args, { detached: true, stdio: 'ignore' }).unref()
    return { ok: true, message: '安装程序已启动，请按提示完成安装', path, launched: true }
  }

  const error = await shell.openPath(path)
  return error
    ? { ok: false, code: 'open_failed', message: errorText('open_failed'), detail: error }
    : { ok: true, message: '已打开安装包', path, launched: true }
}

/** 缓存里已有完好的包就直接用，省掉一次几十 MB 的重复下载 */
async function reuseDownload(
  entry: InstallerEntry,
  targetPath: string,
  onProgress: ProgressHandler | undefined,
  targetId: LocalTargetId
): Promise<number | null> {
  const result = await reuseDownloadedFile({ path: targetPath, sha256: entry.sha256 })
  if (!result.reused) return null

  emit(onProgress, targetId, {
    phase: 'download',
    received: result.size,
    total: result.size,
    percent: 100,
    bytesPerSecond: 0,
    message: '已使用上次下载好的安装包'
  })
  return result.size
}

/**
 * 下载并安装：没有直链时直接返回「安装包准备中」，不打开任何网页。
 * 同一目标同时只允许一个任务，重复点击直接复用进行中的 Promise。
 */
export async function installApp(
  targetId: LocalTargetId,
  options: { downloadDir: string; onProgress?: ProgressHandler }
): Promise<InstallOutcome> {
  const running = inflight.get(targetId)
  if (running) return running

  const task = (async (): Promise<InstallOutcome> => {
    const target = findTarget(targetId)
    if (!target) return { ok: false, code: 'app_not_found', message: errorText('app_not_found') }

    const entries = await loadInstallers()
    const entry = entries.find((item) => item.targetId === targetId)
    if (!entry) return { ok: false, code: 'installer_missing', message: errorText('installer_missing') }

    // 二次校验：即使清单一时被绕过，也不允许第三方下载站经手任何一个应用的安装包
    if (entry.downloadUrl && !isOfficialDownloadFor(targetId, entry.downloadUrl)) {
      return {
        ok: false,
        code: 'installer_untrusted',
        message: errorText('installer_untrusted'),
        detail: entry.downloadUrl
      }
    }

    if (!entry.downloadUrl) {
      return { ok: false, code: 'installer_not_ready', message: errorText('installer_not_ready') }
    }

    // 兜底名只在 URL 没有文件名时用（正常不会走到），后缀仍要跟随平台，
    // 否则 mac 上会存出一个 .exe 让 runInstaller 走错分支
    const fallbackExt = currentEnv().platform === 'darwin' ? 'dmg' : 'exe'
    const fileName = basename(new URL(entry.downloadUrl).pathname) || `${targetId}-setup.${fallbackExt}`
    const targetPath = join(options.downloadDir, fileName)

    // 先看磁盘：下载完才发现装不下，用户白等十几分钟
    const disk = await checkDiskSpace(options.downloadDir, entry.sizeHint)
    if (!disk.ok) {
      const detail = `需要约 ${formatGB(disk.required)}，当前可用 ${formatGB(disk.available ?? 0)}`
      emit(options.onProgress, targetId, {
        phase: 'error',
        received: 0,
        total: 0,
        percent: 0,
        bytesPerSecond: 0,
        code: 'disk_full',
        message: `磁盘空间不够：需要约 ${formatGB(disk.required)}，可用 ${formatGB(disk.available ?? 0)}`
      })
      return {
        ok: false,
        code: 'disk_full',
        message: `磁盘空间不够完成安装：需要约 ${formatGB(disk.required)}，当前可用 ${formatGB(disk.available ?? 0)}。请清理后重试。`,
        detail
      }
    }

    try {
      /**
       * 先报「准备中」再查缓存。
       *
       * 复用判定要算一次 sha256：137MB 的包在慢盘上要好几秒，
       * 这段时间一个事件都没有，界面看起来像没接上点击。
       */
      emit(options.onProgress, targetId, {
        phase: 'download',
        received: 0,
        total: 0,
        percent: 0,
        bytesPerSecond: 0,
        message: '正在准备下载'
      })

      // 已经下好且摘要一致：直接进安装，不再重复拉 46MB
      const reused = await reuseDownload(entry, targetPath, options.onProgress, targetId)
      let received: number =
        reused ??
        (await downloadFile(entry.downloadUrl, targetPath, options.onProgress, targetId)).received

      if (entry.sha256) {
        emit(options.onProgress, targetId, {
          phase: 'verify',
          received,
          total: received,
          percent: 100,
          bytesPerSecond: 0,
          message: '正在确认安装包完整'
        })
        let actual = await sha256Of(targetPath).catch(() => '')
        if (actual.toLowerCase() !== entry.sha256.toLowerCase()) {
          // 复用或断点续传的包不对：删掉重新下一遍，不给用户留一个「点了没反应」的按钮
          await unlink(targetPath).catch(() => undefined)
          received = (
            await downloadFile(entry.downloadUrl, targetPath, options.onProgress, targetId)
          ).received
          actual = await sha256Of(targetPath).catch(() => '')
          if (actual.toLowerCase() !== entry.sha256.toLowerCase()) {
            await unlink(targetPath).catch(() => undefined)
            // 摘要对不上是个技术结论，界面只说「重新下载」
            throw Object.assign(new Error('安装包摘要与清单不一致'), {
              code: 'installer_verify_failed'
            })
          }
        }
      }

      emit(options.onProgress, targetId, {
        phase: 'install',
        received,
        total: received,
        percent: 100,
        bytesPerSecond: 0,
        message: '正在启动安装程序'
      })

      const result = await runInstaller(targetPath, entry.silentArgs ?? [])
      emit(options.onProgress, targetId, {
        phase: result.ok ? 'done' : 'error',
        received,
        total: received,
        percent: 100,
        bytesPerSecond: 0,
        message: result.message
      })
      return result
    } catch (error) {
      /**
       * 保留下载层已经归好的码。
       *
       * 以前这里只认 installer_verify_failed / installer_incomplete，
       * 其余一律压成 install_failed：断网（ECONNRESET）、HTTP 4xx、超时
       * 在界面上都变成同一句「安装没有完成」，用户既不知道该查网络，
       * 也不知道重试有没有意义。现在下载层给的码原样透出，认不出的才兜底。
       */
      const detail = error instanceof Error ? error.message : String(error)
      const code = installErrorCode(error)
      const message = errorText(code)
      emit(options.onProgress, targetId, {
        phase: 'error',
        received: 0,
        total: 0,
        percent: 0,
        bytesPerSecond: 0,
        code,
        message
      })
      return { ok: false, code, message, detail }
    }
  })()

  inflight.set(targetId, task)
  try {
    return await task
  } finally {
    inflight.delete(targetId)
  }
}

/**
 * 安装链路上的异常 → 统一错误码。
 *
 * 下载层已经归好 network / timeout / installer_incomplete 等码，
 * 这里只做「认不认识」的判断，认不出的一律 install_failed。
 */
function installErrorCode(error: unknown): ErrorCode {
  if (typeof error !== 'object' || error === null || !('code' in error)) return 'install_failed'
  const raw = error.code
  if (typeof raw !== 'string') return 'install_failed'
  const normalized = normalizeErrorCode(raw)
  return normalized === 'unknown' ? 'install_failed' : normalized
}

/**
 * 卸载：
 * - Windows：商店包用 Remove-AppxPackage（按包名，不按全名，避免版本变化后匹配不到）；
 *   独立安装的 exe 不做静默卸载（各安装器参数不统一，容易误删数据），打开系统「应用和功能」；
 * - macOS：把 .app 移到废纸篓（可恢复），而不是直接 rm —— 删错了用户还能捞回来。
 */
export async function uninstallApp(state: {
  id: LocalTargetId
  label: string
  installSource?: string
  /** 安装位置：mac 上用来定位要移走的 .app */
  binaryPath?: string
}): Promise<UninstallOutcome> {
  const target = findTarget(state.id)
  if (!target) return { ok: false, code: 'app_not_found', message: errorText('app_not_found') }

  if (process.platform === 'darwin') {
    const appPath = state.binaryPath
    if (appPath && appPath.endsWith('.app') && existsSync(appPath)) {
      const escaped = appPath.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      const failure = await new Promise<string | null>((resolve) => {
        const child = spawn(
          'osascript',
          ['-e', `tell application "Finder" to delete POSIX file "${escaped}"`],
          { stdio: 'ignore' }
        )
        child.on('error', (error) => resolve(error.message))
        child.on('exit', (code) =>
          resolve(code === 0 ? null : '没有删除成功（应用可能正在运行，先从菜单栏退出再试）')
        )
      })
      return failure
        ? { ok: false, code: 'uninstall_failed', message: errorText('uninstall_failed'), detail: failure }
        : { ok: true, message: `已把 ${state.label} 移到废纸篓（可恢复）` }
    }

    await shell.openPath('/Applications')
    return { ok: true, message: '已打开「应用程序」文件夹，可在其中手动卸载' }
  }

  if (state.installSource === 'appx' && target.appxNames?.length) {
    const names = target.appxNames.map((name) => `'${name.replace(/'/g, "''")}'`).join(',')
    const script = `$ErrorActionPreference='Stop'; Get-AppxPackage -Name ${names} | Remove-AppxPackage`
    return new Promise((resolve) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true
      })
      child.on('error', (error) =>
        resolve({ ok: false, code: 'uninstall_failed', message: errorText('uninstall_failed'), detail: error.message })
      )
      child.on('exit', (code) =>
        resolve(
          code === 0
            ? { ok: true, message: `已卸载 ${state.label}` }
            : { ok: false, code: 'uninstall_failed', message: errorText('uninstall_failed'), detail: `exit ${code}` }
        )
      )
    })
  }

  if (state.installSource === 'pwa') {
    return {
      ok: false,
      code: 'manual_uninstall',
      message: errorText('manual_uninstall')
    }
  }

  await shell.openExternal('ms-settings:appsfeatures')
  return { ok: true, message: '已打开系统「应用和功能」，请在其中卸载（可保留对话记录）' }
}
