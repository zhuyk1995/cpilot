import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Copy, Minus, Square, X } from 'lucide-react'
import type { UpdateCheckResult } from '@shared/update'
import { UpdateDialog } from '../settings/UpdateDialog'
import { BRAND } from '../../brand'
import { cn } from '../../lib/format'

/**
 * 品牌标记：与应用图标同一套造型（橙底 + 白色 C，开口处一枚小方块）。
 * 18px 里只保留「C + 一个方块」，其余两个方块缩到这个尺寸只会变成噪点。
 */
function Mark() {
  return (
    <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] bg-[linear-gradient(160deg,#FDA324,#F3740F)]">
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M11.9 14.1A4.4 4.4 0 1 1 11.9 4.9"
          stroke="#FFFFFF"
          strokeWidth="2.7"
          strokeLinecap="round"
          transform="rotate(8 9 9.4)"
        />
        <rect x="12.2" y="12.2" width="2.9" height="2.9" rx="0.85" fill="#B4E1FE" />
      </svg>
    </span>
  )
}

/**
 * 徽标上的版本：开发快照的 `0.1.0-dev.202612020237.84c94eb` 太长也太技术，
 * 换成构建时间（本地时区）更好认；正式版本直接显示版本号。完整版本号放在 title 里。
 */
function updateLabel(version: string | undefined): string {
  if (!version) return ''
  const stamp = version.match(/-dev\.(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/)
  if (!stamp) return version
  const at = new Date(
    Date.UTC(Number(stamp[1]), Number(stamp[2]) - 1, Number(stamp[3]), Number(stamp[4]), Number(stamp[5]))
  )
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`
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

  // 托盘菜单里的「更新至 x.y.z」：数据可能还没到，先取一次再打开弹窗
  useEffect(() => {
    const api = window.cpilot?.update
    if (!api?.onOpen) return
    return api.onOpen(() => {
      void (async () => {
        try {
          const known = await api.last()
          if (known?.hasUpdate) {
            setUpdate(known)
            setDialogOpen(true)
            return
          }
          const checked = await api.check(false)
          if (checked.hasUpdate) {
            setUpdate(checked)
            setDialogOpen(true)
          }
        } catch {
          // 托盘点击不弹错误：拿不到就什么都不做
        }
      })()
    })
  }, [])

  const win = window.cpilot?.win

  return (
    <header className="drag relative z-40 flex h-10 shrink-0 items-center bg-canvas">
      {/* 品牌区：mac 左侧要给红绿灯让位 */}
      <div className={cn('flex min-w-0 items-center gap-2', isMac ? 'pl-[78px]' : 'pl-6')}>
        <Mark />
        <span className="shrink-0 text-[13px] font-semibold tracking-tight text-ink">
          {BRAND.product}
        </span>
        <span className="h-3 w-px shrink-0 bg-line" aria-hidden="true" />
        <span className="truncate text-[12px] text-muted">{BRAND.tagline}</span>
      </div>

      {/* 右侧只有一个组：徽标紧贴窗口按钮。原来徽标和按钮各带一个 ml-auto，被平分到了标题栏正中 */}
      <div className="no-drag ml-auto flex h-full shrink-0 items-center gap-1.5 pr-1">
        {update && (
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            title={`当前 ${update.current}，可更新至 ${update.release?.version ?? ''}`}
            className="flex h-6 items-center gap-1.5 rounded-full border border-warn-line/80 bg-warn-soft px-2.5 text-[11px] font-medium text-warn transition-colors hover:border-orange/50 hover:text-orange"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden="true" />
            新版本 {updateLabel(update.release?.version)}
            <ArrowUpRight size={11} strokeWidth={2.2} className="opacity-70" aria-hidden="true" />
          </button>
        )}

        {!isMac && (
          <div className="flex h-full items-stretch">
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
      </div>

      {dialogOpen && update
        ? createPortal(
            <UpdateDialog result={update} onClose={() => setDialogOpen(false)} />,
            document.body
          )
        : null}
    </header>
  )
}
