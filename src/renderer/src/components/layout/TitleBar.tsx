import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Square, Copy, X } from 'lucide-react'
import type { UpdateCheckResult } from '@shared/update'
import { UpdateDialog } from '../settings/UpdateDialog'
import { BRAND } from '../../brand'
import { cn } from '../../lib/format'

function Mark() {
  return (
    <span className="grid h-[18px] w-[18px] place-items-center rounded-[5px] bg-orange">
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path
          d="M9.2 3.4a4 4 0 1 0 0 5.2"
          stroke="#fff"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    </span>
  )
}

/** 0.1.0-dev.202612010200.abc1234 → 0.1.0 */
function shortVersion(version: string | undefined): string {
  return version?.split('-')[0] ?? ''
}

export function TitleBar() {
  const platform = window.cpilot?.platform ?? 'win32'
  const isMac = platform === 'darwin'
  const [maximized, setMaximized] = useState(false)
  /** 后台检查到的更新：放到标题栏，用户不会错过 */
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  // win 也要判空：preload 缺失或能力不全时不能让整个界面白屏
  useEffect(() => window.cpilot?.win?.onMaximizedChange(setMaximized), [])

  useEffect(() => {
    const api = window.cpilot?.update
    if (!api) return

    // 启动时的检查可能早于窗口就绪：先取一次存档，再订阅后续检查
    void api
      .last()
      .then((last) => {
        if (last?.hasUpdate) setUpdate(last)
      })
      .catch(() => undefined)

    return api.onAvailable((result) => setUpdate(result))
  }, [])

  const win = window.cpilot?.win

  return (
    <header
      className={cn(
        'drag relative z-40 flex h-10 shrink-0 items-center bg-canvas',
        isMac ? 'pl-20 pr-3' : 'pl-6'
      )}
    >
      <div className="flex items-center gap-2">
        <Mark />
        <span className="text-[13px] font-semibold tracking-tight text-ink">{BRAND.product}</span>
        <span className="text-[13px] text-muted-2">|</span>
        <span className="text-[13px] text-muted">{BRAND.tagline}</span>
      </div>

      {update && (
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          className="no-drag ml-auto mr-1 flex items-center gap-1.5 rounded-full border border-warn-line bg-warn-soft px-2.5 py-1 text-[11px] font-medium text-warn transition-colors hover:border-orange/50"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-danger" />
          有新版本 {shortVersion(update.release?.version)}
        </button>
      )}

      {!isMac && (
        <div className="no-drag ml-auto flex h-full items-stretch">
          <button
            type="button"
            aria-label="最小化"
            onClick={() => win?.minimize()}
            className="grid w-[46px] place-items-center text-ink-2 transition-colors hover:bg-ink/5"
          >
            <Minus size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            aria-label={maximized ? '还原' : '最大化'}
            onClick={() => win?.maximize()}
            className="grid w-[46px] place-items-center text-ink-2 transition-colors hover:bg-ink/5"
          >
            {maximized ? (
              <Copy size={12} strokeWidth={1.6} />
            ) : (
              <Square size={12} strokeWidth={1.6} />
            )}
          </button>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => win?.close()}
            className="grid w-[46px] place-items-center text-ink-2 transition-colors hover:bg-[#e81123] hover:text-white"
          >
            <X size={15} strokeWidth={1.6} />
          </button>
        </div>
      )}

      {dialogOpen && update
        ? createPortal(
            <UpdateDialog result={update} onClose={() => setDialogOpen(false)} />,
            document.body
          )
        : null}
    </header>
  )
}
