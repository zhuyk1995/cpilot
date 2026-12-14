import { useSyncExternalStore } from 'react'
import type { AppearanceSnapshot, ResolvedTheme, ThemePreference } from '@shared/appearance'
import { failureText } from './error-copy'

/**
 * 外观状态的单一来源（module store）。
 *
 * 为什么不用 Context：标题栏、设置页、登录页分散在不同路由树里，
 * 而主题需要在任何页面切换时都只维护一份，避免两处各自监听系统变化。
 *
 * 实际生效主题由渲染进程写在 <html data-theme>，CSS 里所有语义变量都挂在这个属性上；
 * 偏好本身落在主进程 prefs.json（跨重启），localStorage 只做首帧缓存，避免启动闪白。
 */

const STORAGE_KEY = 'onekit.theme'
/** 改名前的键；只读一次做迁移，之后按新键写 */
const LEGACY_STORAGE_KEY = 'cpilot.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

export interface AppearanceState extends AppearanceSnapshot {
  /** 偏好读回来之前先别渲染「跟随系统/浅色/深色」的选中态 */
  ready: boolean
  /** 持久化失败时的提示，仅用于设置页 */
  error: string
}

type Listener = () => void

const listeners = new Set<Listener>()

function readCache(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY)
    if (value === 'light' || value === 'dark' || value === 'system') {
      localStorage.setItem(STORAGE_KEY, value)
      localStorage.removeItem(LEGACY_STORAGE_KEY)
      return value
    }
    return 'system'
  } catch {
    return 'system'
  }
}

function writeCache(preference: ThemePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // 隐私模式等场景写不了缓存：不影响主流程，偏好仍在主进程
  }
}

function systemDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DARK_QUERY).matches
    : false
}

function resolve(preference: ThemePreference): ResolvedTheme {
  if (preference === 'system') return systemDark() ? 'dark' : 'light'
  return preference
}

let state: AppearanceState = {
  preference: readCache(),
  resolved: resolve(readCache()),
  ready: false,
  error: ''
}

function applyToDom(resolved: ResolvedTheme): void {
  const root = document.documentElement
  root.dataset['theme'] = resolved
  // 让原生滚动条、表单控件、系统弹窗跟着一起变
  root.style.colorScheme = resolved
}

function commit(patch: Partial<AppearanceState>): void {
  state = { ...state, ...patch }
  applyToDom(state.resolved)
  listeners.forEach((listener) => listener())
}

let initialized = false

/** 在首次渲染前调用：先把主题写到 <html>，再挂监听 */
export function initAppearance(): void {
  if (initialized) return
  initialized = true
  applyToDom(state.resolved)

  window.matchMedia(DARK_QUERY).addEventListener('change', () => {
    // 只有「跟随系统」时系统切换才有意义；显式选了浅/深色时不被打断
    if (state.preference === 'system') commit({ resolved: resolve('system') })
  })

  const api = window.onekit?.appearance
  if (!api) {
    // 浏览器预览：只用 localStorage，够用
    commit({ ready: true })
    return
  }

  void api
    .get()
    .then((snapshot) => {
      writeCache(snapshot.preference)
      commit({ ...snapshot, ready: true, error: '' })
    })
    .catch(() => commit({ ready: true }))
}

/** 切换外观：先本地即时生效，再落盘；失败回滚并给出提示 */
export async function setPreference(next: ThemePreference): Promise<void> {
  const previous = state.preference
  const optimistic = resolve(next)

  writeCache(next)
  commit({ preference: next, resolved: optimistic, error: '', ready: true })

  const api = window.onekit?.appearance
  if (!api) return

  try {
    const applied = await api.set(next)
    writeCache(applied.preference)
    commit({ preference: applied.preference, resolved: applied.resolved })
  } catch (error) {
    writeCache(previous)
    console.warn('[renderer] save appearance failed', error)
    commit({
      preference: previous,
      resolved: resolve(previous),
      error: failureText({ ok: false })
    })
  }
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): AppearanceState {
  return state
}

export function useAppearance(): AppearanceState & {
  setPreference: (next: ThemePreference) => Promise<void>
} {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return { ...snapshot, setPreference }
}
