import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { LocalAppState, LocalTargetId } from '../../shared/local'

/**
 * 上次探测到的安装位置与版本（`<userDataDir>/local-install-hints.json`）。
 *
 * 为什么需要：完整探测要查 PowerShell/注册表、CLI 目标还要真的启动一次 `--version`，
 * 首屏和每次聚焦都重跑一遍很慢。这里把「装在哪、什么版本、二进制什么时候改过」记下来，
 * 下次先走这里：路径还在就直接认，exe 的 mtime 没变就连版本都不再读。
 *
 * 只做加速，不做结论：路径不存在（被卸载/移动）时一律回落完整探测；
 * 卸载成功后由 uninstall 流程显式删掉对应条目。
 */
export interface InstallHint {
  binaryPath?: string
  launchId?: string
  installSource: NonNullable<LocalAppState['installSource']>
  version?: string
  /** 记录时二进制的 mtime；不变就说明程序没被升级/替换，版本号可以复用 */
  binaryMtimeMs?: number
  recordedAt: string
}

type Hints = Partial<Record<LocalTargetId, InstallHint>>

const cache = new Map<string, { mtimeMs: number; hints: Hints }>()

export function installHintsPath(userDataDir: string): string {
  return join(userDataDir, 'local-install-hints.json')
}

/** 读提示表；文件不存在或读坏都按空表处理，加速缓存失败不能影响探测 */
export function readInstallHints(userDataDir: string | undefined): Hints {
  if (!userDataDir) return {}
  const path = installHintsPath(userDataDir)
  let mtimeMs: number
  try {
    mtimeMs = statSync(path).mtimeMs
  } catch {
    return {}
  }
  const hit = cache.get(path)
  if (hit?.mtimeMs === mtimeMs) return hit.hints
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { apps?: Hints }
    const hints = raw.apps && typeof raw.apps === 'object' ? raw.apps : {}
    cache.set(path, { mtimeMs, hints })
    return hints
  } catch {
    return {}
  }
}

/** 临时文件 + rename：探测可能随时被下一次触发，读端不能看到半截 JSON */
function writeHints(userDataDir: string, hints: Hints): void {
  const path = installHintsPath(userDataDir)
  const temp = `${path}.${process.pid}.tmp`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(temp, `${JSON.stringify({ version: 1, apps: hints }, null, 2)}\n`)
  renameSync(temp, path)
  // 刚写完的这份就是最新：立刻更新缓存，避免同进程内按旧 mtime 命中原缓存
  cache.set(path, { mtimeMs: statSync(path).mtimeMs, hints })
}

/** 完整探测结束后重写一遍；只记已安装且拿得到落点的目标 */
export function recordInstallHints(userDataDir: string | undefined, states: LocalAppState[]): void {
  if (!userDataDir) return
  const apps: Hints = {}
  for (const state of states) {
    if (!state.installed) continue
    if (!state.binaryPath && !state.launchId) continue
    let binaryMtimeMs: number | undefined
    if (state.binaryPath) {
      try {
        binaryMtimeMs = statSync(state.binaryPath).mtimeMs
      } catch {
        binaryMtimeMs = undefined
      }
    }
    apps[state.id] = {
      binaryPath: state.binaryPath,
      launchId: state.launchId,
      installSource: state.installSource ?? 'path',
      version: state.version,
      binaryMtimeMs,
      recordedAt: new Date().toISOString()
    }
  }
  try {
    writeHints(userDataDir, apps)
  } catch {
    // 加速表写不进去不影响功能：下一次完整探测重试
  }
}

/** 卸载成功后删掉提示，免得下次先信一个已经被移走的路径 */
export function forgetInstallHint(userDataDir: string | undefined, id: LocalTargetId): void {
  if (!userDataDir) return
  const hints = readInstallHints(userDataDir)
  if (!(id in hints)) return
  const apps = { ...hints }
  delete apps[id]
  try {
    writeHints(userDataDir, apps)
  } catch {
    // 同上：删不掉也只是下次多走一次完整探测
  }
}
