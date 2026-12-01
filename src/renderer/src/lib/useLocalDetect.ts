import { useCallback, useEffect, useState } from 'react'
import type { LocalAppState } from '@shared/local'

export interface LocalDetectResult {
  /** null 表示首次探测尚未返回 */
  apps: Record<string, LocalAppState> | null
  loading: boolean
  redetect: (force?: boolean) => void
}

/**
 * 探测本机安装状态的共享入口。
 * 概览页与详情页共用，保证「重新检测」在两处得到同一份结果。
 */
export function useLocalDetect(): LocalDetectResult {
  const [apps, setApps] = useState<Record<string, LocalAppState> | null>(null)

  const redetect = useCallback((force = false) => {
    const api = window.cpilot?.local
    if (!api) {
      setApps({})
      return
    }
    api
      .detect(force)
      .then((report) => {
        setApps(Object.fromEntries(report.apps.map((item) => [item.id, item])))
      })
      .catch((error: unknown) => {
        console.warn('[renderer] local detect failed', error)
        setApps({})
      })
  }, [])

  useEffect(() => {
    redetect()
  }, [redetect])

  // 外部可能直接改配置文件：窗口重新获得焦点时补一次探测（800ms 去抖）
  useEffect(() => {
    let timer: number | undefined

    const onFocus = (): void => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        redetect()
      }, 800)
    }

    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [redetect])

  return { apps, loading: apps === null, redetect }
}
