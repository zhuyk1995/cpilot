import { useEffect, useState } from 'react'
import type { ModelPreferenceId } from '@shared/model-preset'

/**
 * 界面偏好（停用列表 + 用途偏好）。
 *
 * 侧边栏与概览共用同一份来源：窗口重新获得焦点、或详情页改完停用状态后派发
 * `onekit:prefs-changed`，都会重新读一次，避免两个位置各说各话。
 */
export interface PrefsState {
  disabled: string[]
  /** 用户选过的用途偏好；undefined 表示没选过 */
  modelPreference?: { id: ModelPreferenceId; source: string; chosenAt: string }
  /** 概览提示条点过「不用了」的时间 */
  modelPreferencePromptDismissedAt?: string
  ready: boolean
}

export function notifyPrefsChanged(): void {
  window.dispatchEvent(new Event('onekit:prefs-changed'))
}

export function usePrefs(): PrefsState {
  const [disabled, setDisabled] = useState<string[]>([])
  const [modelPreference, setModelPreference] = useState<PrefsState['modelPreference']>()
  const [dismissedAt, setDismissedAt] = useState<string>()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true

    const load = (): void => {
      const api = window.onekit?.prefs
      if (!api) {
        setReady(true)
        return
      }
      void api
        .read()
        .then((prefs) => {
          if (!alive) return
          setDisabled(prefs.disabled)
          setModelPreference(prefs.modelPreference)
          setDismissedAt(prefs.modelPreferencePromptDismissedAt)
          setReady(true)
        })
        .catch(() => {
          if (alive) setReady(true)
        })
    }

    load()
    window.addEventListener('focus', load)
    window.addEventListener('onekit:prefs-changed', load)
    return () => {
      alive = false
      window.removeEventListener('focus', load)
      window.removeEventListener('onekit:prefs-changed', load)
    }
  }, [])

  return {
    disabled,
    ...(modelPreference ? { modelPreference } : {}),
    ...(dismissedAt ? { modelPreferencePromptDismissedAt: dismissedAt } : {}),
    ready
  }
}
