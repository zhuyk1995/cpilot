import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { UninstallEntry } from './inspect.ts'

/**
 * 从卸载注册表解析「装在哪、主程序叫什么」。
 *
 * 为什么需要：应用装在默认目录、但主程序名和产品名不一致时（Loop 0.1.22 的界面进程叫
 * echo-hand.exe），只靠穷举路径永远猜不到。NSIS / Tauri 安装器会把
 * InstallLocation 与 DisplayIcon 写进注册表，这两个字段才是权威答案。
 */

/** DisplayName 去噪：忽略大小写与「(User)」「(x64)」这类后缀 */
function normalizeName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s*\((user|x64|x86|64-bit|32-bit)\)$/i, '')
    .trim()
}

/** 注册表里的路径常带引号与图标索引：`"C:\App\a.exe",0` → `C:\App\a.exe` */
export function cleanRegistryPath(raw: string | undefined): string {
  const value = String(raw ?? '').trim()
  if (!value) return ''
  // 先去掉 `,0` 这类图标索引，再剥引号——顺序反了会留下半个引号
  return value
    .replace(/,\s*-?\d+$/, '')
    .replace(/^"+/, '')
    .replace(/"+$/, '')
    .trim()
}

/** 按显示名找注册表条目；名字相同优先，其次允许「Loop (User)」这种带后缀的写法 */
export function pickUninstallEntry(
  entries: UninstallEntry[],
  names: string[]
): UninstallEntry | undefined {
  if (names.length === 0) return undefined
  const wanted = names.map(normalizeName)
  const scored = entries
    .map((entry) => {
      const actual = normalizeName(entry.name)
      const exact = wanted.indexOf(actual)
      if (exact >= 0) return { entry, score: 0 }
      const prefixed = wanted.some((name) => actual.startsWith(`${name} `))
      return prefixed ? { entry, score: 1 } : undefined
    })
    .filter((item): item is { entry: UninstallEntry; score: number } => item !== undefined)
    .sort((a, b) => a.score - b.score)
  return scored[0]?.entry
}

/**
 * 从条目的安装目录里挑主程序：DisplayIcon 更靠谱（安装器写的就是启动目标），
 * 但它有时指向 .ico 或空，这时再按候选名在 InstallLocation 里找。
 */
export function pickExecutable(
  entry: UninstallEntry,
  executableNames: string[],
  exists: (path: string) => boolean = existsSync
): string | undefined {
  const icon = cleanRegistryPath(entry.icon)
  if (icon && /\.exe$/i.test(icon) && exists(icon)) return icon

  const location = cleanRegistryPath(entry.location)
  if (!location) return undefined
  for (const name of executableNames) {
    const candidate = join(location, name)
    if (exists(candidate)) return candidate
  }
  return undefined
}

export interface RegistryInstall {
  binaryPath: string
  version?: string
  /** 命中的注册表显示名，用于日志 */
  matchedName: string
}

/** 注册表兜底：找到「名字对得上 + 主程序确实存在」的条目才算数 */
export function resolveFromRegistry(
  entries: UninstallEntry[],
  target: { registryNames?: string[]; executableNames?: string[] },
  exists: (path: string) => boolean = existsSync
): RegistryInstall | undefined {
  const names = target.registryNames ?? []
  const wanted = names.map(normalizeName)
  for (const entry of entries) {
    const actual = normalizeName(entry.name)
    const matches = wanted.some((name) => actual === name || actual.startsWith(`${name} `))
    if (!matches) continue

    const binaryPath = pickExecutable(entry, target.executableNames ?? [], exists)
    if (!binaryPath) continue
    return {
      binaryPath,
      version: entry.version.trim() || undefined,
      matchedName: entry.name
    }
  }
  return undefined
}
