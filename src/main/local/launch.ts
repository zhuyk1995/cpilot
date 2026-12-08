import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import type { LocalAppState } from '../../shared/local'
import { errorText, type ErrorCode } from '../../shared/errors.ts'
import { findTarget } from './targets.ts'

/** Electron shell 的最小结构；不直接 import electron 类型，保持本模块可被纯 Node 加载 */
interface ShellLike {
  openPath(path: string): Promise<string>
}

/**
 * shell 只在 Electron 进程里存在。静态 import 会让整条探测链
 * （autoprovision → detect → process → launch）在纯 Node 下加载即失败，
 * 集成测试与 probe 脚本都跑不了——改为运行时动态获取：
 * Electron 内拿到真实 shell；纯 Node 下 electron 包导出的是二进制路径字符串，取不到 shell，优雅降级。
 */
async function openWithShell(path: string): Promise<string | undefined> {
  try {
    const mod = (await import('electron')) as unknown as {
      shell?: ShellLike
      default?: { shell?: ShellLike }
    }
    const shell = mod.shell ?? mod.default?.shell
    if (!shell?.openPath) return 'electron shell 不可用（非 Electron 环境）'
    return await shell.openPath(path)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export interface OpenOutcome {
  ok: boolean
  code?: ErrorCode
  message?: string
  detail?: string
}

/**
 * 启动已安装的应用。
 *
 * - 商店包（MSIX）：必须用 AUMID 激活（shell:AppsFolder\<AUMID>），直接跑 exe 会丢应用模型
 * - 独立安装：交给 shell.openPath，由系统按 exe 关联打开
 * - CLI：开一个终端并执行命令，而不是后台裸跑
 */
export async function openApp(state: LocalAppState): Promise<OpenOutcome> {
  if (!state.installed) {
    return { ok: false, code: 'app_not_installed', message: errorText('app_not_installed') }
  }

  // 商店包与 PWA 都注册了 AUMID，必须走 AppsFolder 激活
  if ((state.installSource === 'appx' || state.installSource === 'pwa') && state.launchId) {
    try {
      spawn('explorer.exe', [`shell:AppsFolder\\${state.launchId}`], {
        detached: true,
        stdio: 'ignore'
      }).unref()
      return { ok: true, message: `已启动 ${state.label}` }
    } catch (error) {
      return {
        ok: false,
        code: 'launch_failed',
        message: errorText('launch_failed'),
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }

  const target = findTarget(state.id)
  if (target?.kind === 'cli') return openTerminal(target.cliCommand ?? 'claude')

  const path = state.launchId ?? state.binaryPath
  if (!path || !existsSync(path)) {
    return { ok: false, code: 'launch_failed', message: errorText('launch_failed'), detail: 'launch path missing' }
  }

  const error = await openWithShell(path)
  return error
    ? { ok: false, code: 'launch_failed', message: errorText('launch_failed'), detail: error }
    : { ok: true, message: `已启动 ${state.label}` }
}

function openTerminal(command: string): OpenOutcome {
  try {
    if (process.platform === 'win32') {
      // start 第一个引号参数是窗口标题，必须留空，否则会被当成标题
      spawn('cmd.exe', ['/c', 'start', '', 'cmd', '/k', command], {
        cwd: homedir(),
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true
      }).unref()
      return { ok: true, message: `已打开终端并执行 ${command}` }
    }

    if (process.platform === 'darwin') {
      spawn('osascript', ['-e', `tell application "Terminal" to do script "${command}"`], {
        detached: true,
        stdio: 'ignore'
      }).unref()
      return { ok: true, message: `已打开终端并执行 ${command}` }
    }

    spawn('x-terminal-emulator', ['-e', command], { detached: true, stdio: 'ignore' }).unref()
    return { ok: true, message: `已打开终端并执行 ${command}` }
  } catch (error) {
    return {
      ok: false,
      code: 'launch_failed',
      message: errorText('launch_failed'),
      detail: error instanceof Error ? error.message : String(error)
    }
  }
}
