/**
 * 应用运行状态与重启。
 *
 * 为什么需要：配置写的是磁盘文件，正在运行的应用不会重新读，
 * 用户改完看起来「没生效」。这里负责判断进程是否在跑，并在用户点「重启」时
 * 先结束进程再按原方式启动。
 */
import { execFile } from 'node:child_process'
import type { LocalAppState } from '../../shared/local'
import { openApp } from './launch.ts'
import { matchRunning, parseTasklistCsv } from './process-names.ts'
import { findTarget } from './targets.ts'

const isWin = process.platform === 'win32'

let cache: { at: number; names: Set<string> } | null = null

function run(command: string, args: string[], timeout = 5000): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout) => resolve(error ? '' : (stdout ?? ''))
    )
  })
}

/**
 * 当前正在运行的进程名（小写、去掉 .exe）。
 * tasklist 一次拿全表，比逐个 Get-Process 快；3 秒内复用同一份结果。
 */
export async function listRunningProcesses(force = false): Promise<Set<string>> {
  if (!isWin) return new Set()
  if (!force && cache && Date.now() - cache.at < 3000) return cache.names

  const output = await run('tasklist', ['/NH', '/FO', 'CSV'])
  if (!output) return cache?.names ?? new Set()

  const names = parseTasklistCsv(output)
  cache = { at: Date.now(), names }
  return names
}

/** 某个目标是否正在运行；CLI 目标不做判断（进程名与桌面端重名） */
export function isTargetRunning(state: LocalAppState, running: Set<string>): boolean {
  const target = findTarget(state.id)
  const names = target?.processNames ?? []
  if (names.length === 0) return false
  return matchRunning(names, running)
}

/** 结束进程；不存在或没权限都当作已结束，不阻塞后续启动 */
async function killByName(name: string): Promise<void> {
  if (!isWin) return
  await run('taskkill', ['/IM', `${name}.exe`, '/F'], 8000)
}

export interface RestartResult {
  ok: boolean
  message?: string
}

/**
 * 重启应用：先结束所有同名进程，等它真正退出，再按探测到的启动方式打开。
 * 只由用户点「重启」触发，不做静默后台重启。
 */
export async function restartApp(state: LocalAppState): Promise<RestartResult> {
  const target = findTarget(state.id)
  if (!target) return { ok: false, message: '未识别的应用' }
  if (!state.installed) return { ok: false, message: '本机还没有安装这个应用' }

  const names = target.processNames ?? []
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
 * `blocking: false` 时只用已有快照，不现查 tasklist——查一次要 500ms 上下，
 * 首屏路径等不起；running 只是「要不要提示重启」，晚一步由后台补刷完全够用。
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
