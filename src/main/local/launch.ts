import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { shell } from 'electron'
import type { LocalAppState } from '../../shared/local'
import { errorText, type ErrorCode } from '../../shared/errors.ts'
import { findTarget } from './targets.ts'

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

  const error = await shell.openPath(path)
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
