import { useCallback, useEffect, useRef, useState } from 'react'

export interface AuthStatusState {
  /** 是否已经问过主进程（没问过之前不要把「未登录」渲染出来） */
  checked: boolean
  loggedIn: boolean
  refresh: () => void
}

/**
 * 登录态。首次设置清单的第二步靠它，登录结果由主进程回推，
 * 用户从浏览器回来后这里会自动刷新，不需要再点一次。
 */
export function useAuthStatus(): AuthStatusState {
  const [state, setState] = useState({ checked: false, loggedIn: false })
  const seq = useRef(0)

  const refresh = useCallback(() => {
    const api = window.cpilot?.auth
    if (!api) {
      // 浏览器预览没有桥接：按未登录处理，清单仍然是可看的完整形态
      setState({ checked: true, loggedIn: false })
      return
    }
    const id = ++seq.current
    void api
      .status()
      .then((result) => {
        if (id === seq.current) setState({ checked: true, loggedIn: result.loggedIn })
      })
      .catch(() => {
        if (id === seq.current) setState({ checked: true, loggedIn: false })
      })
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    const api = window.cpilot?.auth
    if (!api?.onResult) return
    return api.onResult((result) => {
      if (result.ok) refresh()
    })
  }, [refresh])

  return { ...state, refresh }
}
