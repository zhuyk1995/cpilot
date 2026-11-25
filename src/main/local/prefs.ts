import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from './atomic.ts'

export interface Prefs {
  version: 1
  /** 应用 -> 可选项 id -> 开关状态 */
  options: Record<string, Record<string, boolean>>
  /** 已停用的应用：不卸载，仅从概览隐藏 */
  disabled: string[]
}

const FILE_NAME = 'prefs.json'

function emptyPrefs(): Prefs {
  return { version: 1, options: {}, disabled: [] }
}

export async function readPrefs(userDataDir: string): Promise<Prefs> {
  const filePath = join(userDataDir, FILE_NAME)
  try {
    const raw = await readFile(filePath, 'utf8')
    if (!raw.trim()) return emptyPrefs()
    const parsed = JSON.parse(raw) as Partial<Prefs>
    return {
      version: 1,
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
