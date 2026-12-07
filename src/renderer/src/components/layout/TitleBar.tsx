import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Copy, Minus, Square, X } from 'lucide-react'
import type { UpdateCheckResult } from '@shared/update'
import { UpdateDialog } from '../settings/UpdateDialog'
import { BRAND } from '../../brand'
import { ProductMark } from '../ui/ProductMark'
import { TextButton } from '../ui/Button'
import { cn } from '../../lib/format'

/**
 * 窗口按钮（最小化 / 最大化 / 关闭）：
 * 它不是应用内的胶囊按钮，而是贴合窗口边缘的系统区域——46px 宽、整格命中、
 * 只有 hover 底色，关闭键用系统红。单独抽出来是为了「尺寸与 hover 只定义一次」，
 * 也顺手补上键盘焦点环（原来三个裸 button 都没有）。
 */
function WindowControl({
  label,
  onClick,
  danger = false,
  children
}: {
  label: string
  onClick: () => void
  danger?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        'grid w-[46px] place-items-center text-ink-2 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange/40',
        danger ? 'hover:bg-[#e81123] hover:text-white' : 'hover:bg-ink/5'
      )}
    >
      {children}
    </button>
  )
}

/**
 * 品牌标记：与应用图标同一枚钥匙孔（一次登录，所有应用直接用）。
 *
 * 图标底色换成米白之后，标题栏里不必再套一个色块——画布本身就是米白的，
 * 色块会变成一块看不见的方块。这里直接画橙色钥匙孔，深浅两套主题跟着 --color-orange 走。
 */
function Mark() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-orange"
    >
      <circle cx="8" cy="5.2" r="3.7" fill="currentColor" />
      <path
        d="M6.85 7.5 6 12.1q-.16 1 .82 1h2.36q.98 0 .82-1L9.15 7.5Z"
        fill="currentColor"
      />
    </svg>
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
        <ProductMark />
        <span className="shrink-0 text-[13px] font-semibold tracking-tight text-ink">
          {BRAND.product}
        </span>
        <span className="h-3 w-px shrink-0 bg-line" aria-hidden="true" />
        <span className="truncate text-[12px] text-muted">{BRAND.tagline}</span>
      </div>

      {/* 右侧只有一个组：徽标紧贴窗口按钮。原来徽标和按钮各带一个 ml-auto，被平分到了标题栏正中 */}
      <div className="no-drag ml-auto flex h-full shrink-0 items-center gap-1.5 pr-1">
        {update && (
          <TextButton
            variant="badgeWarn"
            onClick={() => setDialogOpen(true)}
            title={`当前 ${update.current}，可更新至 ${update.release?.version ?? ''}`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden="true" />
            新版本 {updateLabel(update.release?.version)}
            <ArrowUpRight size={11} strokeWidth={2.2} className="opacity-70" aria-hidden="true" />
          </TextButton>
        )}

        {!isMac && (
          <div className="flex h-full items-stretch">
            <WindowControl label="最小化" onClick={() => win?.minimize()}>
              <Minus size={14} strokeWidth={1.6} />
            </WindowControl>
            <WindowControl
              label={maximized ? '还原' : '最大化'}
              onClick={() => win?.maximize()}
            >
              {maximized ? (
                <Copy size={12} strokeWidth={1.6} />
              ) : (
                <Square size={12} strokeWidth={1.6} />
              )}
            </WindowControl>
            <WindowControl label="关闭" danger onClick={() => win?.close()}>
              <X size={15} strokeWidth={1.6} />
            </WindowControl>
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
