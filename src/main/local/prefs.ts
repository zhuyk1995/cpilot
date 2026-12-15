import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AlertLog } from '../../shared/alerts.ts'
import { DEFAULT_THEME, isThemePreference, type ThemePreference } from '../../shared/appearance.ts'
import type { LocalTargetId } from '../../shared/local'
import {
  isModelPreferenceId,
  MODEL_PRESET_VERSION,
  type ModelPreferenceId
} from '../../shared/model-preset.ts'
import { writeFileAtomic } from './atomic.ts'

/** 用户选过的用途偏好：id + 什么时候、在哪选的 */
export interface ModelPreferenceRecord {
  id: ModelPreferenceId
  chosenAt: string
  source: 'onboarding' | 'settings' | 'legacy-config'
  presetVersion: string
}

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
  /** 概览顶部三步清单走完后记下时间：以后不再显示 */
  checklistDoneAt?: string
  /**
   * 首启向导走完 / 跳过后记下时间：以后不再进入向导。
   *
   * 不能和 `checklistDoneAt` 共用一个字段：清单是**自动**完成的（检测、登录、配置三步
   * 走完就写），老用户升级上来时清单早就写过了，于是向导被永久判定为「已走过」——
   * 装完之后再也看不到「选择要用的应用」这一步，只剩一张空概览。
   */
  wizardDoneAt?: string
  /**
   * 最近一次导出诊断包：时间 + 保存路径。
   * 只记「导出」，不记「上传」——本工具不上传任何诊断信息（见设置页隐私文案）。
   */
  diagnostics?: { lastAt: string; lastPath: string }
  /**
   * 用途偏好（写代码 / 通用对话 / 快便宜）。缺失即视为没选过，
   * 此时写入路径沿用全局 gateway.model 的老行为。
   */
  modelPreference?: ModelPreferenceRecord
  /**
   * targetId -> 我们上次写进这个应用的模型。
   * 用来区分「我们写的」与「用户手填的」：配置里的 model 与这里不一致就说明用户自己改过，
   * 之后一律不再覆盖。
   */
  modelWrites?: Record<string, { model: string; at: string }>
  /** 用户在概览点了「不用了」：之后再提示就是骚扰 */
  modelPreferencePromptDismissedAt?: string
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

/**
 * 用途偏好：id 不认识、或没有选择时间，整段丢弃。
 * 半截记录比没有更糟——写入路径会以为用户选过，于是不再回退到老行为。
 */
function normalizeModelPreference(value: unknown): ModelPreferenceRecord | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as {
    id?: unknown
    chosenAt?: unknown
    source?: unknown
    presetVersion?: unknown
  }
  if (!isModelPreferenceId(raw.id)) return undefined
  if (typeof raw.chosenAt !== 'string' || !raw.chosenAt.trim()) return undefined
  const source =
    raw.source === 'onboarding' || raw.source === 'settings' || raw.source === 'legacy-config'
      ? raw.source
      : 'settings'
  return {
    id: raw.id,
    chosenAt: raw.chosenAt,
    source,
    presetVersion:
      typeof raw.presetVersion === 'string' && raw.presetVersion.trim()
        ? raw.presetVersion
        : MODEL_PRESET_VERSION
  }
}

/** 写入记录：模型名必须非空；坏项丢弃，不影响其它目标 */
function normalizeModelWrites(value: unknown): Record<string, { model: string; at: string }> | undefined {
  if (!value || typeof value !== 'object') return undefined
  const writes: Record<string, { model: string; at: string }> = {}
  for (const [targetId, item] of Object.entries(value as Record<string, unknown>)) {
    if (!targetId || !item || typeof item !== 'object') continue
    const raw = item as { model?: unknown; at?: unknown }
    if (typeof raw.model !== 'string' || !raw.model.trim()) continue
    writes[targetId] = {
      model: raw.model,
      at: typeof raw.at === 'string' && raw.at.trim() ? raw.at : ''
    }
  }
  return Object.keys(writes).length > 0 ? writes : undefined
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
    const wizardDoneAt =
      typeof parsed.wizardDoneAt === 'string' && parsed.wizardDoneAt.trim()
        ? parsed.wizardDoneAt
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
    const modelPreference = normalizeModelPreference(parsed.modelPreference)
    const modelWrites = normalizeModelWrites(parsed.modelWrites)
    const modelPreferencePromptDismissedAt =
      typeof parsed.modelPreferencePromptDismissedAt === 'string' &&
      parsed.modelPreferencePromptDismissedAt.trim()
        ? parsed.modelPreferencePromptDismissedAt
        : undefined
    return {
      version: 1,
      // 老版本没有这个字段（或值被手改坏）：退回跟随系统
      theme: isThemePreference(parsed.theme) ? parsed.theme : DEFAULT_THEME,
      // 缺省时不写这个键，避免被当成「更新过但版本为空」
      ...(lastSeenVersion ? { lastSeenVersion } : {}),
      ...(alerts ? { alerts } : {}),
      ...(checklistDoneAt ? { checklistDoneAt } : {}),
      ...(wizardDoneAt ? { wizardDoneAt } : {}),
      ...(diagnostics ? { diagnostics } : {}),
      ...(modelPreference ? { modelPreference } : {}),
      ...(modelWrites ? { modelWrites } : {}),
      ...(modelPreferencePromptDismissedAt ? { modelPreferencePromptDismissedAt } : {}),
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

/** 首启向导走完 / 跳过：记下时间，之后启动直接进主界面 */
export async function setWizardDone(userDataDir: string, at: string): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, { ...prefs, wizardDoneAt: at })
}

/** 用途偏好：向导或设置页选一次，写入路径据此解析模型 */
export async function setModelPreference(
  userDataDir: string,
  id: ModelPreferenceId,
  source: ModelPreferenceRecord['source'],
  at: string
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, {
    ...prefs,
    modelPreference: { id, chosenAt: at, source, presetVersion: MODEL_PRESET_VERSION }
  })
}

/**
 * 记下「我们往这个应用写过哪个模型」。
 * 只记成功的写入：失败也记的话，用户手填的值会被误判成「我们写的」，下次就被覆盖。
 */
export async function recordModelWrite(
  userDataDir: string,
  targetId: LocalTargetId,
  model: string,
  at: string
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, {
    ...prefs,
    modelWrites: { ...(prefs.modelWrites ?? {}), [targetId]: { model, at } }
  })
}

/** 概览提示条点「不用了」：记下时间，90 天内不再提 */
export async function dismissModelPreferencePrompt(
  userDataDir: string,
  at: string
): Promise<Prefs> {
  const prefs = await readPrefs(userDataDir)
  return writePrefs(userDataDir, { ...prefs, modelPreferencePromptDismissedAt: at })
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
