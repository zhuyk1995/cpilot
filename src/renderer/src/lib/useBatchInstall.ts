import { useCallback, useRef, useState } from 'react'
import type { LocalTargetId } from '@shared/local'
import { failureText } from './error-copy'

export type QueueState = 'queued' | 'running' | 'done' | 'failed' | 'skipped'

export interface QueueItem {
  id: string
  state: QueueState
  message?: string
}

/**
 * 串行安装队列。
 *
 * 为什么串行：安装器会弹系统窗口、抢焦点，并行装三四个应用在小白眼里就是「屏幕乱闪」；
 * 而且并发下载会互相拖慢，看不出进度。一个装完再装下一个，界面只需要展示当前这一项。
 */
export function useBatchInstall(onFinished: () => void) {
  const [items, setItems] = useState<Record<string, QueueItem>>({})
  const [running, setRunning] = useState(false)
  const cancelled = useRef(false)

  const patch = useCallback((id: string, next: Partial<QueueItem>) => {
    setItems((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { id, state: 'queued' }), ...next } }))
  }, [])

  const run = useCallback(
    async (ids: LocalTargetId[]) => {
      const api = window.cpilot?.local
      if (!api) {
        onFinished()
        return
      }

      cancelled.current = false
      setRunning(true)
      setItems(Object.fromEntries(ids.map((id) => [id, { id, state: 'queued' as QueueState }])))

      for (const id of ids) {
        if (cancelled.current) {
          patch(id, { state: 'skipped' })
          continue
        }
        patch(id, { state: 'running' })
        try {
          const result = await api.install(id)
          patch(id, {
            state: result.ok ? 'done' : 'failed',
            message: result.ok ? result.message : failureText(result)
          })
        } catch (error) {
          console.warn('[renderer] install failed', error)
          patch(id, { state: 'failed', message: failureText({ ok: false }) })
        }
      }

      setRunning(false)
      onFinished()
    },
    [onFinished, patch]
  )

  /** 跳过还没开始的：正在跑的那个不打断，避免留下装了一半的应用 */
  const skipRest = useCallback(() => {
    cancelled.current = true
  }, [])

  return { items, running, run, skipRest }
}
