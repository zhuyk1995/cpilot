import { useSyncExternalStore } from 'react'
import type { AppInstallProgress } from '@shared/local'

/**
 * 安装进度的全局单源。
 * 详情页与侧边栏共享同一份状态：任务由主进程推送，不靠各页面自己轮询。
 */
type Listener = () => void

const progressByTarget = new Map<string, AppInstallProgress>()
const listeners = new Set<Listener>()
let subscribed = false

function emit(): void {
  for (const listener of listeners) listener()
}

function ensureSubscription(): void {
  if (subscribed) return
  subscribed = true

  const api = window.cpilot?.local
  if (!api) return

  api.onInstallProgress((progress) => {
    if (progress.phase === 'done' || progress.phase === 'error') {
      // 结束后保留 3 秒，让界面能显示「已完成 / 失败」，随后自动清理
      progressByTarget.set(progress.targetId, progress)
      emit()
      window.setTimeout(() => {
        progressByTarget.delete(progress.targetId)
        emit()
      }, 3000)
      return
    }
    progressByTarget.set(progress.targetId, progress)
    emit()
  })
}

function subscribe(listener: Listener): () => void {
  ensureSubscription()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): string {
  // 快照必须包含进度值，否则 51% → 60% 这类变化不会触发重渲染
  return [...progressByTarget.values()]
    .map((item) => `${item.targetId}:${item.phase}:${item.percent}:${item.received}`)
    .sort()
    .join('|')
}

/** 正在安装的应用 id 列表（用于侧边栏状态点） */
export function useInstallingIds(): string[] {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  if (!snapshot) return []
  return [...new Set(snapshot.split('|').map((entry) => entry.split(':')[0]))]
}

/** 某个应用当前的安装进度（没有则 undefined） */
export function useInstallProgress(targetId: string): AppInstallProgress | undefined {
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return progressByTarget.get(targetId)
}
