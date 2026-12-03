import { useCallback, useEffect, useState } from 'react'
import type { DashboardData } from '@shared/api'
import { failureText } from './error-copy'

export type DashboardState =
  /** 浏览器预览（无主进程桥接）：仍用 mock，便于调样式 */
  | { status: 'preview' }
  | { status: 'loading' }
  | { status: 'ready'; data: DashboardData }
  | { status: 'unauthenticated'; message: string }
  | { status: 'error'; code?: string; message: string }

/**
 * 概览数据：一次 IPC 取回余额 / 用量 / 趋势 / 模型分布 / 最近请求。
 * 未登录时不回退假数据，交给页面显示登录引导。
 */
export function useDashboard(sourceApp?: string): {
  state: DashboardState
  refresh: () => void
} {
  const [state, setState] = useState<DashboardState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)

  const refresh = useCallback(() => setNonce((value) => value + 1), [])

  useEffect(() => {
    const api = window.cpilot?.api
    if (!api) {
      setState({ status: 'preview' })
      return
    }

    let cancelled = false
    setState({ status: 'loading' })

    void api
      .dashboard(sourceApp ? { sourceApp } : {})
      .then((result) => {
        if (cancelled) return
        if (result.ok && result.data) {
          setState({ status: 'ready', data: result.data })
          return
        }
        if (result.code === 'auth_required' || result.code === 'session_expired') {
          setState({ status: 'unauthenticated', message: failureText(result) })
          return
        }
        setState({
          status: 'error',
          code: result.code,
          message: failureText(result)
        })
      })
      .catch((error: unknown) => {
        console.warn('[renderer] dashboard load failed', error)
        if (!cancelled) setState({ status: 'error', message: failureText({ ok: false }) })
      })

    return () => {
      cancelled = true
    }
  }, [sourceApp, nonce])

  return { state, refresh }
}
