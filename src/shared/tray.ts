/**
 * 托盘菜单的内容模型（纯函数）。
 *
 * 主进程只负责把这里产出的条目翻译成 Electron 菜单并绑动作，
 * 文案与顺序都在这里定，能单测，也不会和界面上的说法漂移。
 *
 * 约定：托盘里**不出现任何错误文案**。取数失败时调用方保留上一次的值，
 * 这里只负责把「有值 / 还没有值」渲染成不同的一行。
 */

export interface TrayStats {
  /** 今日请求次数 */
  requests: number
  /** 今日消耗（积分） */
  cost: number
}

export interface TrayAppItem {
  id: string
  label: string
}

export interface TrayMenuState {
  stats: TrayStats | null
  apps: TrayAppItem[]
  /** 有新版本时填版本号；没有更新传空串 */
  updateVersion: string
}

export type TrayMenuEntry =
  | { kind: 'stats'; label: string }
  | { kind: 'header'; label: string }
  | { kind: 'app'; label: string; appId: string }
  | { kind: 'update'; label: string }
  | { kind: 'action'; label: string; action: 'show' | 'check' | 'quit' }
  | { kind: 'separator' }

function money(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/** 第一行：只读的今日用量。没有数据时给一个中性占位，不说「失败」 */
export function statsLabel(stats: TrayStats | null): string {
  if (!stats) return '今日用量 —'
  return `今日 ${stats.requests} 次 · ${money(stats.cost)} 积分`
}

export function buildTrayMenu(state: TrayMenuState): TrayMenuEntry[] {
  const entries: TrayMenuEntry[] = [{ kind: 'stats', label: statsLabel(state.stats) }, { kind: 'separator' }]

  if (state.apps.length > 0) {
    entries.push({ kind: 'header', label: '已接入应用' })
    for (const app of state.apps) {
      entries.push({ kind: 'app', label: app.label, appId: app.id })
    }
  } else {
    // 没有应用不是错误，只是一句中性说明；没装应用的新机器也能看懂
    entries.push({ kind: 'header', label: '暂无已接入的应用' })
  }

  entries.push({ kind: 'separator' })

  if (state.updateVersion) {
    entries.push({ kind: 'update', label: `更新至 ${state.updateVersion}` })
    entries.push({ kind: 'separator' })
  }

  entries.push({ kind: 'action', label: '打开主窗口', action: 'show' })
  entries.push({ kind: 'action', label: '检查更新', action: 'check' })
  entries.push({ kind: 'separator' })
  entries.push({ kind: 'action', label: '退出 CPilot', action: 'quit' })

  return entries
}

/** 悬停提示：更新与今日用量都不阻塞主流程，有什么拼什么 */
export function tooltipFor(state: TrayMenuState): string {
  const parts = ['CPilot']
  if (state.updateVersion) parts.push(`可更新至 ${state.updateVersion}`)
  if (state.stats) parts.push(`今日 ${state.stats.requests} 次`)
  return parts.join(' · ')
}
