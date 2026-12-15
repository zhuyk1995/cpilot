import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { InstallSource } from '../../shared/local'
import { cleanRegistryPath } from './install-locate.ts'
import { TARGETS } from './targets.ts'

/**
 * Windows 安装清单：一次 PowerShell 查询拿到商店包（MSIX/AppX）与开始菜单项。
 *
 * 为什么不用注册表：Claude 与 ChatGPT 桌面端在本机都是 MSIX 包（WindowsApps 下），
 * 注册表 Uninstall 里根本没有条目；MSIX 的唯一可靠来源是 Get-AppxPackage，
 * 启动则要靠 AUMID（Get-StartApps 的 AppID）。
 */

export interface AppxPackage {
  name: string
  version: string
  installLocation: string
  familyName: string
}

export interface StartApp {
  name: string
  appId: string
}

export interface UninstallEntry {
  /** 控制面板里显示的名字，如「Loop」 */
  name: string
  version: string
  /** InstallLocation；部分安装器不写，为空串 */
  location: string
  /** DisplayIcon，通常是主程序 exe；带 `,0` 索引与引号时已清理 */
  icon: string
}

export interface WindowsInventory {
  packages: AppxPackage[]
  startApps: StartApp[]
  uninstalls: UninstallEntry[]
  /** 查询失败时的原因，探测结果降级为路径匹配 */
  error?: string
}

/** PowerShell 侧用短键名，减少 JSON 体积 */
interface RawPackage {
  n: string
  v: string
  p: string
  f: string
}

interface RawStartApp {
  n: string
  id: string
}

interface RawUninstall {
  n: string
  v: string
  p: string
  i: string
}

const EMPTY: WindowsInventory = { packages: [], startApps: [], uninstalls: [] }

/** 8 秒拿不到就当没有：界面不能被一次系统查询卡住 */
const QUERY_TIMEOUT = 8000
/**
 * 清单缓存有效期：5 分钟。
 *
 * 这份数据的用途是「本机装了哪些应用」，用户不会每几秒装一次软件；
 * 而重新拉一次要 2.5–3 秒（查商店包 + 开始菜单 + 卸载注册表），
 * 所以宁可吃 5 分钟前的快照，也不要每次窗口聚焦都卡 3 秒。
 * 用户点「重新检测」会带 force，直接绕过缓存。
 */
const CACHE_TTL = 5 * 60_000
/** 落盘文件名：冷启动先读它，界面能立刻有内容 */
const CACHE_FILE = 'local-inventory.json'

let cache: { at: number; value: WindowsInventory } | undefined
let inflight: Promise<WindowsInventory> | undefined
/** 落盘位置（userDataDir），主进程启动时设置；没设置就只用内存缓存 */
let cacheDir: string | undefined

export function setInventoryCacheDir(dir: string | undefined): void {
  cacheDir = dir
}

/** 清掉内存里的快照（测试与「完全重新检测」用；磁盘缓存不动） */
export function resetInventoryCache(): void {
  cache = undefined
}

/** 清掉内存与落盘快照：装完/卸载后立刻重探，必须两层一起作废 */
export function invalidateInventoryCache(): void {
  cache = undefined
  const path = cachePath()
  if (!path) return
  try {
    rmSync(path, { force: true })
  } catch {
    // 删不掉只影响下次探测的速度，不影响结果
  }
}

const cachePath = (): string | undefined => (cacheDir ? join(cacheDir, CACHE_FILE) : undefined)

function readDiskCache(): { at: number; value: WindowsInventory } | undefined {
  const path = cachePath()
  if (!path || !existsSync(path)) return undefined
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as {
      at?: number
      packages?: AppxPackage[]
      startApps?: StartApp[]
      uninstalls?: UninstallEntry[]
    }
    if (!raw.at || !Array.isArray(raw.packages)) return undefined
    return {
      at: raw.at,
      value: {
        packages: raw.packages,
        startApps: raw.startApps ?? [],
        uninstalls: raw.uninstalls ?? []
      }
    }
  } catch {
    return undefined
  }
}

function writeDiskCache(at: number, value: WindowsInventory): void {
  const path = cachePath()
  if (!path || !cacheDir) return
  try {
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(path, `${JSON.stringify({ at, ...value })}\n`)
  } catch {
    // 写不进去只影响下次冷启动的速度，不影响功能
  }
}

/**
 * 同步取一份「上次的清单」，不触发任何系统查询。
 * 首屏用它先渲染；是否过期由 stale 返回给调用方决定要不要后台补刷。
 */
export function peekWindowsInventory(): { inventory: WindowsInventory; stale: boolean } {
  const now = Date.now()
  if (cache) return { inventory: cache.value, stale: now - cache.at > CACHE_TTL }
  const disk = readDiskCache()
  if (disk) {
    cache = disk
    return { inventory: disk.value, stale: now - disk.at > CACHE_TTL }
  }
  return { inventory: EMPTY, stale: true }
}

/**
 * PowerShell 侧的名称过滤器，从 TARGETS 汇总，不在这里另写一份。
 *
 * 这里曾经写死成 `Loop|DeepSeek|Claude|ChatGPT`，于是 AIGC Studio 的卸载条目
 * 在 PowerShell 里就被丢掉了——注册表里明明有（DisplayName「AIGC Studio 0.4.43」、
 * DisplayIcon 指向 D:\Program Files\AIGC Studio），到不了 resolveFromRegistry 那一步，
 * 界面一直显示未安装。登记了 registryNames 的目标必须在过滤器里出现，否则等于没登记。
 */
export function nameFilter(): string {
  const names = new Set<string>()
  for (const target of TARGETS) {
    for (const name of target.registryNames ?? []) names.add(name)
    for (const name of target.appxNames ?? []) names.add(name)
  }
  // PowerShell 的 -match 是正则：转义元字符，避免名字里的 `.` `(` 被当成语法
  return [...names]
    .sort()
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
}

export const INVENTORY_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  // 商店包与卸载注册表都按同一份名称表过滤：两边都来自 TARGETS，不会各写一套
  `$pattern = '${nameFilter().replace(/'/g, "''")}'`,
  '$pkgs = @(Get-AppxPackage | Where-Object { $_.Name -match $pattern } | ForEach-Object {',
  '  [pscustomobject]@{ n = $_.Name; v = [string]$_.Version; p = [string]$_.InstallLocation; f = [string]$_.PackageFamilyName }',
  '})',
  '$apps = @(Get-StartApps | ForEach-Object { [pscustomobject]@{ n = [string]$_.Name; id = [string]$_.AppID } })',
  // 卸载注册表：NSIS / Tauri 安装器的安装位置与主程序线索（Loop 主程序叫 echo-hand.exe，猜路径猜不到）
  '$keys = @(',
  "  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
  "  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
  "  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
  ')',
  '$un = @($keys | ForEach-Object { Get-ItemProperty -Path $_ } |',
  '  Where-Object { $_.DisplayName -match $pattern } |',
  '  ForEach-Object { [pscustomobject]@{ n = [string]$_.DisplayName; v = [string]$_.DisplayVersion;',
  '    p = [string]$_.InstallLocation; i = [string]$_.DisplayIcon } })',
  '[pscustomobject]@{ pkgs = $pkgs; apps = $apps; un = $un } | ConvertTo-Json -Compress -Depth 5'
].join('\n')

function runPowerShell(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: QUERY_TIMEOUT, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        if (error && !stdout?.trim()) {
          reject(error)
          return
        }
        resolve(stdout ?? '')
      }
    )
  })
}

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

/** 注册表里的路径常带引号与图标索引：`"C:\App\a.exe",0` → `C:\App\a.exe` */
const cleanPath = cleanRegistryPath

/** 商店包 + 开始菜单项 + 卸载注册表；5 秒内复用上一次结果，避免连续探测重复拉起 PowerShell */
export async function queryWindowsInventory(force = false): Promise<WindowsInventory> {
  if (process.platform !== 'win32') return EMPTY

  if (!force && cache && Date.now() - cache.at < CACHE_TTL) return cache.value
  // 内存里没有、磁盘上有且还新鲜：直接用，不必再查一次系统
  if (!force) {
    const disk = readDiskCache()
    if (disk && Date.now() - disk.at < CACHE_TTL) {
      cache = disk
      return disk.value
    }
  }
  if (inflight) return inflight

  inflight = (async (): Promise<WindowsInventory> => {
    try {
      const stdout = await runPowerShell(INVENTORY_SCRIPT)
      const parsed = JSON.parse(stdout.trim() || '{}') as {
        pkgs?: RawPackage | RawPackage[]
        apps?: RawStartApp | RawStartApp[]
        un?: RawUninstall | RawUninstall[]
      }
      const value: WindowsInventory = {
        packages: asArray(parsed.pkgs).map((item) => ({
          name: item.n,
          version: item.v,
          installLocation: item.p,
          familyName: item.f
        })),
        startApps: asArray(parsed.apps).map((item) => ({ name: item.n, appId: item.id })),
        uninstalls: asArray(parsed.un)
          .map((item) => ({
            name: String(item.n ?? '').trim(),
            version: String(item.v ?? '').trim(),
            location: cleanPath(item.p),
            icon: cleanPath(item.i)
          }))
          .filter((item) => item.name !== '')
      }
      cache = { at: Date.now(), value }
      writeDiskCache(cache.at, value)
      return value
    } catch (error) {
      const value: WindowsInventory = {
        ...EMPTY,
        error: error instanceof Error ? error.message : 'inventory query failed'
      }
      // 失败也缓存，避免每次探测都卡 8 秒；用户点「重新检测」可等 TTL 过期
      cache = { at: Date.now(), value }
      return value
    } finally {
      inflight = undefined
    }
  })()

  return inflight
}

/** 版本号去掉末尾的 .0：4.23118.1.0 → 4.23118.1 */
export function normalizeVersion(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const parts = raw.trim().split('.').filter(Boolean)
  while (parts.length > 3 && parts[parts.length - 1] === '0') parts.pop()
  return parts.length >= 2 ? parts.join('.') : raw.trim()
}

export interface ResolvedInstall {
  installed: boolean
  version?: string
  binaryPath?: string
  launchId?: string
  installSource?: InstallSource
  error?: string
}

/** 路径探测：先看已知绝对路径，再到 PATH 里按名查找（GUI 进程 PATH 常与终端不同） */
export function resolveFromPath(name: string): string | undefined {
  const raw = process.env['PATH'] ?? ''
  const isWin = process.platform === 'win32'
  const dirs = raw.split(isWin ? ';' : ':').filter(Boolean)
  const exts = isWin ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean) : ['']

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + (isWin ? ext.toLowerCase() : ''))
      if (existsSync(candidate)) return candidate
      if (isWin) {
        const upper = join(dir, name + ext.toUpperCase())
        if (existsSync(upper)) return upper
      }
    }
  }
  return undefined
}

export function resolveByPaths(candidates: string[], binaries: string[]): string | undefined {
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  for (const name of binaries) {
    const hit = resolveFromPath(name)
    if (hit) return hit
  }
  return undefined
}
