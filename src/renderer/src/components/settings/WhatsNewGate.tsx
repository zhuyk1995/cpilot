import { useEffect, useState } from 'react'
import { findEntryForVersion } from '@shared/changelog'
import { CHANGELOG } from '../../data/changelog'
import { WhatsNewDialog } from './ReleaseNotes'

/** 一次会话只问一次主进程：PageShell 会在路由切换时重新挂载 */
let asked = false

/**
 * 更新后首次启动弹一次「本次更新内容」。
 * 弹不弹由主进程判断（比较 prefs 里记的上次版本），这里只负责展示与回执。
 */
export function WhatsNewGate() {
  const [pending, setPending] = useState<{ from: string; to: string } | null>(null)

  useEffect(() => {
    if (asked) return
    asked = true

    const api = window.cpilot?.changelog
    if (!api) return

    let alive = true
    void api
      .pending()
      .then((value) => {
        if (alive && value) setPending(value)
      })
      .catch(() => undefined)

    return () => {
      alive = false
    }
  }, [])

  if (!pending) return null

  // 说明来自打包进来的 CHANGELOG：当前版本没写条目时退回最新一条，总比弹空窗好
  const entry = findEntryForVersion(CHANGELOG, pending.to) ?? CHANGELOG[0]
  if (!entry) return null

  const close = (): void => {
    setPending(null)
    void window.cpilot?.changelog.seen().catch(() => undefined)
  }

  return (
    <WhatsNewDialog version={pending.to} from={pending.from} entry={entry} onClose={close} />
  )
}
