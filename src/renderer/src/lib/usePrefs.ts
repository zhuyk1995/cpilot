import { useEffect, useState } from 'react'

/**
 * 界面偏好（当前只用到「停用」列表）。
 *
 * 侧边栏与概览共用同一份来源：窗口重新获得焦点、或详情页改完停用状态后派发
 * `cpilot:prefs-changed`，都会重新读一次，避免两个位置各说各话。
 */
export interface PrefsState {
  disabled: string[]
  ready: boolean
}

export function notifyPrefsChanged(): void {
  window.dispatchEvent(new Event('cpilot:prefs-changed'))
}

export function usePrefs(): PrefsState {
  const [disabled, setDisabled] = useState<string[]>([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true

    const load = (): void => {
      const api = window.cpilot?.prefs
      if (!api) {
        setReady(true)
        return
      }
      void api
        .read()
        .then((prefs) => {
          if (!alive) return
          setDisabled(prefs.disabled)
          setReady(true)
        })
        .catch(() => {
          if (alive) setReady(true)
        })
    }

    load()
    window.addEventListener('focus', load)
    window.addEventListener('cpilot:prefs-changed', load)
    return () => {
      alive = false
      window.removeEventListener('focus', load)
      window.removeEventListener('cpilot:prefs-changed', load)
    }
  }, [])

  return { disabled, ready }
}
