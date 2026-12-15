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
import {
  matchRunning,
  parseProcessSnapshot,
  parsePsElapsed,
  parseTasklistCsv,
  targetStartTime,
  type ProcessSnapshot
} from './process-names.ts'
import { findTarget, processNamesFor, TARGETS } from './targets.ts'

const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'

let cache: (ProcessSnapshot & { at: number }) | null = null

/** 所有目标声明过的进程名：只查这些，不把系统全表搬进来 */
const TARGET_PROCESS_NAMES = [...new Set(TARGETS.flatMap((target) => processNamesFor(target)))]

/**
 * 跑一条系统命令，拿它的 stdout。
 *
 * 非零退出码也保留 stdout：PowerShell 的 `Get-Process -Name <不存在>` 会写一条
 * 非终止错误并把退出码置 1，但前面已经打出来的行是有效的——按退出码一刀切会把
 * 整张进程表丢成空表，于是「运行中」永远判定为未运行。
 */
function run(command: string, args: string[], timeout = 5000): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (_error, stdout) => resolve(stdout ?? '')
    )
  })
}

/**
 * Windows：一次 PowerShell 拿「进程名 + 启动时间」。
 *
 * 为什么不继续用 tasklist：它只给进程名，答不了「这个实例是不是在这次写入之后启动的」。
 * 实测 PowerShell 全表约 0.45s（tasklist 0.6s），没有额外代价。
 * 只取需要的名字，避免把几百个进程的启动时间都算一遍。
 */
function startQuery(names: string[]): Promise<string> {
  const quoted = names.map((name) => `'${name.replace(/'/g, "''")}'`).join(',')
  const script =
    `$wanted = @(${quoted}); ` +
    `foreach ($n in $wanted) { ` +
    `Get-Process -Name $n -ErrorAction SilentlyContinue | ForEach-Object { ` +
    `try { $ms = [DateTimeOffset]$_.StartTime; "$($_.ProcessName)|$($ms.ToUnixTimeMilliseconds())" } catch { } } }; exit 0`
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000)
}

/**
 * 当前正在运行的进程名（小写；Windows 去掉 .exe）与各自的启动时间。
 *
 * Windows 用一次 PowerShell 同时拿名字与启动时间（全表 0.45s）；
 * macOS 用 `ps -axo comm=,etimes=`（comm 是完整路径，etimes 是已运行秒数）。
 * 两边都 3 秒内复用：详情页与概览会连着问两次。
 */
export async function listRunningProcesses(force = false): Promise<ProcessSnapshot> {
  const empty: ProcessSnapshot = { names: new Set(), starts: new Map() }
  if (!isWin && !isMac) return empty
  if (!force && cache && Date.now() - cache.at < 3000) return cache

  if (isMac) {
    const output = await run('ps', ['-axo', 'comm=,etimes='])
    if (!output) return cache ?? empty
    const snapshot = parsePsElapsed(output, Date.now())
    cache = { at: Date.now(), ...snapshot }
    return cache
  }

  const raw = await startQuery(TARGET_PROCESS_NAMES)
  if (raw) {
    cache = { at: Date.now(), ...parseProcessSnapshot(raw) }
    return cache
  }

  // PowerShell 不可用（被策略禁用 / 超时）：退回 tasklist，只拿得到名字。
  // 没有启动时间就无法判断「这次运行读没读到新配置」，调用方会按「可能要重启」处理。
  const output = await run('tasklist', ['/NH', '/FO', 'CSV'])
  if (!output) return cache ?? empty
  cache = { at: Date.now(), names: parseTasklistCsv(output), starts: new Map() }
  return cache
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
export function peekRunningProcesses(): ProcessSnapshot | undefined {
  return cache ?? undefined
}

/**
 * 应用运行状态：给详情页/概览用。
 *
 * 除了 `running`，还给出 `runningSince`（这次运行最早的进程启动时间）。
 * 只有 running 时界面无法回答「重启过了为什么还提示重启」——判断依据必须是
 * 「配置写入时间晚于进程启动时间」，见 `needsRestartFor`。
 *
 * `blocking: false` 时只用已有快照，不现查进程表——Windows 上一次 PowerShell 0.45s，
 * mac 上 ps 也要几十到上百毫秒，首屏路径等不起；running 只是「要不要提示重启」，
 * 晚一步由后台补刷完全够用。
 */
export async function readRunningState(
  states: LocalAppState[],
  options: { blocking?: boolean } = {}
): Promise<LocalAppState[]> {
  const blocking = options.blocking ?? true
  const snapshot = blocking ? await listRunningProcesses() : peekRunningProcesses()
  if (!snapshot || snapshot.names.size === 0) return states
  return states.map((state) => {
    const target = findTarget(state.id)
    if (!target) return state
    const names = processNamesFor(target)
    if (!matchRunning(names, snapshot.names)) return { ...state, running: false }
    const since = targetStartTime(names, snapshot.starts)
    return { ...state, running: true, ...(since !== undefined ? { runningSince: since } : {}) }
  })
}
