import { useCallback, useEffect, useRef, useState } from 'react'
import type { LocalAppState, LocalReport } from '@shared/local'

export interface LocalDetectResult {
  /** null 表示首帧还没拿到任何结果 */
  apps: Record<string, LocalAppState> | null
  loading: boolean
  /** 这批结果是什么时候扫的（可能来自缓存），界面用来提示「x 分钟前」 */
  scannedAt: string | null
  redetect: (force?: boolean) => void
}

/** 两次结果的字段没变就不重渲染，避免后台补刷回来时界面无谓闪一下 */
function sameStates(
  a: Record<string, LocalAppState>,
  b: Record<string, LocalAppState>
): boolean {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
}

/**
 * 探测本机安装状态的共享入口。
 *
 * 时序：挂载时先拿 fast 结果（吃上次的快照，百毫秒级）→ 后台 full 回来时通过
 * `local:detect:update` 推送，这里合并进去。窗口重新聚焦只触发 fast，
 * 是否重新查系统清单由主进程按 5 分钟 TTL 决定。
 */
export function useLocalDetect(): LocalDetectResult {
  const [apps, setApps] = useState<Record<string, LocalAppState> | null>(null)
  const [scannedAt, setScannedAt] = useState<string | null>(null)
  const mounted = useRef(true)

  const apply = useCallback((report: LocalReport) => {
    if (!mounted.current) return
    const next = Object.fromEntries(report.apps.map((item) => [item.id, item]))
    setApps((prev) => (prev && sameStates(prev, next) ? prev : next))
    setScannedAt(report.scannedAt)
  }, [])

  const redetect = useCallback(
    (force = false) => {
      const api = window.cpilot?.local
      if (!api) {
        setApps({})
        return
      }
      api
        .detect(force)
        .then(apply)
        .catch((error: unknown) => {
          console.warn('[renderer] local detect failed', error)
          setApps({})
        })
    },
    [apply]
  )

  useEffect(() => {
    mounted.current = true
    redetect()

    // 后台完整探测晚一步到达，直接合并，不打断当前交互
    const unsubscribe = window.cpilot?.local?.onDetectUpdate?.(apply)
    return () => {
      mounted.current = false
      unsubscribe?.()
    }
  }, [apply, redetect])

  // 外部可能直接改配置文件：窗口重新获得焦点时补一次（800ms 去抖，走 fast 路径）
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

  return { apps, loading: apps === null, scannedAt, redetect }
}
