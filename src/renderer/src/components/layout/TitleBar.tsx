import { useEffect, useState } from 'react'
import { Minus, Square, Copy, X } from 'lucide-react'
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

export function TitleBar() {
  const platform = window.cpilot?.platform ?? 'win32'
  const isMac = platform === 'darwin'
  const [maximized, setMaximized] = useState(false)

  useEffect(() => window.cpilot?.win.onMaximizedChange(setMaximized), [])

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

      {!isMac && (
        <div className="no-drag ml-auto flex h-full items-stretch">
          <button
            type="button"
            aria-label="最小化"
            onClick={() => win?.minimize()}
            className="grid w-[46px] place-items-center text-ink-2 transition-colors hover:bg-black/5"
          >
            <Minus size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            aria-label={maximized ? '还原' : '最大化'}
            onClick={() => win?.maximize()}
            className="grid w-[46px] place-items-center text-ink-2 transition-colors hover:bg-black/5"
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
    </header>
  )
}