/**
 * 外观（浅色 / 深色 / 跟随系统）的共享定义。
 * 主进程与渲染进程都必须从这里取字面量和换算规则，避免两端各写一套。
 */

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const DEFAULT_THEME: ThemePreference = 'system'

const PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (PREFERENCES as readonly string[]).includes(value)
}

/** 偏好 + 系统当前是否深色 → 实际生效的主题 */
export function resolveTheme(preference: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemDark ? 'dark' : 'light'
  return preference
}

/**
 * 窗口底色：与 CSS 里的 canvas 保持一致。
 * 窗口创建早于首帧，先用它填色，避免深色下启动闪一下米白。
 */
export const THEME_BACKGROUND: Record<ResolvedTheme, string> = {
  light: '#F5F2EC',
  dark: '#16130F'
}

export interface AppearanceSnapshot {
  preference: ThemePreference
  /** 实际生效主题（跟随系统时由主进程按 nativeTheme 换算） */
  resolved: ResolvedTheme
}
