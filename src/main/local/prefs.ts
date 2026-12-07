import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AlertLog } from '../../shared/alerts.ts'
import { DEFAULT_THEME, isThemePreference, type ThemePreference } from '../../shared/appearance.ts'
import { writeFileAtomic } from './atomic.ts'

export interface Prefs {
  version: 1
  /** 界面外观：跟随系统 / 浅色 / 深色 */
  theme: ThemePreference
  /** 上次启动时的版本号：用来判断「是不是刚更新过」，决定要不要弹本次更新内容 */
  lastSeenVersion?: string
  /** 应用 -> 可选项 id -> 开关状态 */
  options: Record<string, Record<string, boolean>>
  /** 已停用的应用：不卸载，仅从概览隐藏 */
  disabled: string[]
  /** 余额 / 预算提醒：enabled 默认开；log 记录每个状态最近一次提醒的日期 */
  alerts?: { enabled: boolean; log: AlertLog }
  /** 首次设置清单走完后记下时间：以后不再显示 */
  checklistDoneAt?: string
  /**
   * 最近一次导出诊断包：时间 + 保存路径。
   * 只记「导出」，不记「上传」——本工具不上传任何诊断信息（见设置页隐私文案）。
   */
  diagnostics?: { lastAt: string; lastPath: string }
}

const FILE_NAME = 'prefs.json'

function emptyPrefs(): Prefs {
  return { version: 1, theme: DEFAULT_THEME, options: {}, disabled: [] }
}

function normalizeAlerts(value: unknown): { enabled: boolean; log: AlertLog } | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as { enabled?: unknown; log?: unknown }
  const log: AlertLog = {}
  if (raw.log && typeof raw.log === 'object') {
    for (const [kind, day] of Object.entries(raw.log as Record<string, unknown>)) {
      if (typeof day === 'string' && day) log[kind] = day
    }
  }
  // enabled 只有显式写 false 才算关，缺省一律视为开
  return { enabled: raw.enabled !== false, log }
}

/** 提醒设置：老文件没有这段，按默认开启处理 */
export function alertPrefs(prefs: Prefs): { enabled: boolean; log: AlertLog } {
  return { enabled: prefs.alerts?.enabled ?? true, log: prefs.alerts?.log ?? {} }
}

export async function readPrefs(userDataDir: string): Promise<Prefs> {
  const filePath = join(userDataDir, FILE_NAME)
  try {
    const raw = await readFile(filePath, 'utf8')
    if (!raw.trim()) return emptyPrefs()
    const parsed = JSON.parse(raw) as Partial<Prefs>
    const alerts = normalizeAlerts(parsed.alerts)
    const checklistDoneAt =
      typeof parsed.checklistDoneAt === 'string' && parsed.checklistDoneAt.trim()
        ? parsed.checklistDoneAt
        : undefined
    const lastSeenVersion =
      typeof parsed.lastSeenVersion === 'string' && parsed.lastSeenVersion.trim()
        ? parsed.lastSeenVersion
        : undefined
    const diagnostics =
      parsed.diagnostics &&
      typeof parsed.diagnostics === 'object' &&
      typeof parsed.diagnostics.lastAt === 'string' &&
      parsed.diagnostics.lastAt.trim()
        ? {
            lastAt: parsed.diagnostics.lastAt,
            lastPath:
              typeof parsed.diagnostics.lastPath === 'string' ? parsed.diagnostics.lastPath : ''
          }
        : undefined
    return {
      version: 1,
      // 老版本没有这个字段（或值被手改坏）：退回跟随系统
      theme: isThemePreference(parsed.theme) ? parsed.theme : DEFAULT_THEME,
      // 缺省时不写这个键，避免被当成「更新过但版本为空」
      ...(lastSeenVersion ? { lastSeenVersion } : {}),
      ...(alerts ? { alerts } : {}),
      ...(checklistDoneAt ? { checklistDoneAt } : {}),
      ...(diagnostics ? { diagnostics } : {}),
      options: parsed.options ?? {},
      disabled: Array.isArray(parsed.disabled) ? parsed.disabled : []
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyPrefs()
    // 偏好文件损坏不影响主流程，按默认值继续（与配置文件的严格策略不同：这里无数据损失风险）
    return emptyPrefs()
  }
}

export async function writePrefs(userDataDir: string, prefs: Prefs): Promise<Prefs> {
  await writeFileAtomic(join(userDataDir, FILE_NAME), `${JSON.stringify(prefs, null, 2)}\n`)
  return prefs
}

export async function setOption(
  userDataDir: string,
  appId: string,
  optionId: string,
  value: boolean
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  const appOptions = { ...(prefs.options[appId] ?? {}) }
  appOptions[optionId] = value
  return writePrefs(userDataDir, { ...prefs, options: { ...prefs.options, [appId]: appOptions } })
}

export async function setDisabled(
  userDataDir: string,
  appId: string,
  disabled: boolean
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  const set = new Set(prefs.disabled)
  if (disabled) set.add(appId)
  else set.delete(appId)
  return writePrefs(userDataDir, { ...prefs, disabled: [...set] })
}

/** 记下本次已经看过的版本：下次启动就不再弹「本次更新内容」 */
export async function setLastSeenVersion(
  userDataDir: string,
  version: string
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, { ...prefs, lastSeenVersion: version })
}

/** 外观偏好：写盘后由主进程同步 nativeTheme，下次启动直接沿用 */
export async function setTheme(
  userDataDir: string,
  theme: ThemePreference
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, { ...prefs, theme })
}

/** 设置页开关 */
export async function setAlertsEnabled(userDataDir: string, enabled: boolean): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  const current = alertPrefs(prefs)
  return writePrefs(userDataDir, { ...prefs, alerts: { ...current, enabled } })
}

/** 记录「今天已经提醒过」：下次同一状态当天不再弹 */
export async function writeAlertLog(userDataDir: string, log: AlertLog): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  const current = alertPrefs(prefs)
  return writePrefs(userDataDir, { ...prefs, alerts: { ...current, log } })
}

/** 首次设置清单完成：记下时间，之后不再出现 */
export async function setChecklistDone(userDataDir: string, at: string): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, { ...prefs, checklistDoneAt: at })
}

/** 记录最近一次导出诊断包：设置页「最近一次导出」读它 */
export async function setDiagnosticsExport(
  userDataDir: string,
  at: string,
  path: string
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, { ...prefs, diagnostics: { lastAt: at, lastPath: path } })
}
