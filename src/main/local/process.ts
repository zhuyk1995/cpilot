/**
 * 应用运行状态与重启。
 *
 * 为什么需要：配置写的是磁盘文件，正在运行的应用不会重新读，
 * 用户改完看起来「没生效」。这里负责判断进程是否在跑，并在用户点「重启」时
 * 先结束进程再按原方式启动。
 *
 * 平台差异（macOS 上这条路径此前是空的，等于「永远未运行、重启杀不掉」）：
 *   Windows  tasklist / taskkill /IM xxx.exe /F
 *   macOS    ps -axo comm= / pkill -x xxx
 * 两者都走同一套「取全表 → 精确匹配名字」的逻辑，只是命令和名字形态不同。
 */
import { execFile } from 'node:child_process'
import type { LocalAppState } from '../../shared/local'
import { errorText, type ErrorCode } from '../../shared/errors.ts'
import { openApp } from './launch.ts'
import { matchRunning, parsePsComm, parseTasklistCsv } from './process-names.ts'
import { findTarget, processNamesFor } from './targets.ts'

const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'

let cache: { at: number; names: Set<string> } | null = null

function run(command: string, args: string[], timeout = 5000): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout) => resolve(error ? '' : (stdout ?? ''))
    )
  })
}

/**
 * 当前正在运行的进程名（小写；Windows 去掉 .exe）。
 *
 * Windows 用 tasklist 一次拿全表，比逐个 Get-Process 快；
 * macOS 用 `ps -axo comm=`（comm 是完整路径，不截断）。两边都 3 秒内复用。
 */
export async function listRunningProcesses(force = false): Promise<Set<string>> {
  if (!isWin && !isMac) return new Set()
  if (!force && cache && Date.now() - cache.at < 3000) return cache.names

  const output = isMac
    ? await run('ps', ['-axo', 'comm='])
    : await run('tasklist', ['/NH', '/FO', 'CSV'])
  if (!output) return cache?.names ?? new Set()

  const names = isMac ? parsePsComm(output) : parseTasklistCsv(output)
  cache = { at: Date.now(), names }
  return names
}

/** 某个目标是否正在运行；CLI 目标不做判断（进程名与桌面端重名） */
export function isTargetRunning(state: LocalAppState, running: Set<string>): boolean {
  const target = findTarget(state.id)
  if (!target) return false
  const names = processNamesFor(target)
  if (names.length === 0) return false
  return matchRunning(names, running)
}

/** 结束进程；不存在或没权限都当作已结束，不阻塞后续启动 */
async function killByName(name: string): Promise<void> {
  if (isMac) {
    // -x 精确匹配进程名，避免 pkill 模糊匹配把别的应用一起杀掉
    await run('pkill', ['-x', name], 8000)
    return
  }
  if (!isWin) return
  await run('taskkill', ['/IM', `${name}.exe`, '/F'], 8000)
}

export interface RestartResult {
  ok: boolean
  code?: ErrorCode
  message?: string
  detail?: string
}

/**
 * 重启应用：先结束所有同名进程，等它真正退出，再按探测到的启动方式打开。
 * 只由用户点「重启」触发，不做静默后台重启。
 */
export async function restartApp(state: LocalAppState): Promise<RestartResult> {
  const target = findTarget(state.id)
  if (!target) return { ok: false, code: 'app_not_found', message: errorText('app_not_found') }
  if (!state.installed) {
    return { ok: false, code: 'app_not_installed', message: errorText('app_not_installed') }
  }

  const names = processNamesFor(target)
  if (names.length > 0) {
    await Promise.all(names.map((name) => killByName(name)))
    // 给应用一点退出时间，否则新实例会被旧实例的单实例锁挡回去
    await new Promise((resolve) => setTimeout(resolve, 1200))
    cache = null
  }

  return openApp(state)
}

/** 缓存里的进程快照（不触发查询）；没有就返回 undefined */
export function peekRunningProcesses(): Set<string> | undefined {
  return cache?.names
}

/**
 * 应用运行状态：给详情页/概览用。
 *
 * `blocking: false` 时只用已有快照，不现查进程表——Windows 上一次 tasklist 500ms，
 * mac 上 ps 也要几十到上百毫秒，首屏路径等不起；running 只是「要不要提示重启」，
 * 晚一步由后台补刷完全够用。
 */
export async function readRunningState(
  states: LocalAppState[],
  options: { blocking?: boolean } = {}
): Promise<LocalAppState[]> {
  const blocking = options.blocking ?? true
  const running = blocking ? await listRunningProcesses() : peekRunningProcesses()
  if (!running || running.size === 0) return states
  return states.map((state) => ({ ...state, running: isTargetRunning(state, running) }))
}
