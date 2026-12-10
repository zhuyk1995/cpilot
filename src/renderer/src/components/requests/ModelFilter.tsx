import { useEffect, useRef, useState } from 'react'
import { modelDisplayName } from '@shared/model-name'
import type { RequestLogModelOption } from '@shared/requests'
import { cn, formatCredits, formatInt } from '../../lib/format'

interface ModelFilterProps {
  /** 当前筛选的模型 id；空串 = 全部 */
  value: string
  options: RequestLogModelOption[]
  loading: boolean
  error: string
  onChange: (id: string) => void
}

/**
 * 表头里的模型筛选：点标题展开，选完立刻关。
 *
 * 选项来自 `usage?groupBy=model`，只含这个窗口里真用过的模型——
 * 从 `/public/models` 目录（77 个 id）里挑，绝大多数选了就是空表。
 *
 * 接口的 `model` 是精确匹配（`gpt-image` 这种前缀查不到），所以这里只提供整 id，
 * 不做「系列」聚合：目录里 gpt-image-2.5-flare / -sunburst 各自是独立 family，
 * 硬按前缀归组反而会把用户以为的一项拆成多次请求。
 */
export function ModelFilter({ value, options, loading, error, onChange }: ModelFilterProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  // 点面板外面关掉；不用全局监听滚动，页面本身不滚时也会被遮罩挡住
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const active = value ? modelDisplayName(value) : ''

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={value || '按模型筛选'}
        className={cn(
          'inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 text-[11px] transition-colors',
          value ? 'text-ink' : 'text-muted-2 hover:text-ink-2'
        )}
      >
        <span className="truncate">{active || '模型'}</span>
        {value && <span className="text-muted-2">·</span>}
        <span className="shrink-0 text-[9px] leading-none">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-20 mt-1 w-[280px] overflow-hidden rounded-xl border border-line bg-card shadow-float">
          <div className="max-h-[280px] overflow-y-auto py-1" role="listbox">
            <button
              type="button"
              role="option"
              aria-selected={value === ''}
              onClick={() => {
                onChange('')
                setOpen(false)
              }}
              className={cn(
                'flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors hover:bg-soft',
                value === '' && 'bg-soft'
              )}
            >
              <span className="text-[12px] text-ink-2">全部模型</span>
            </button>

            {loading && <div className="px-3 py-2 text-[12px] text-muted">正在读取…</div>}
            {!loading && error && (
              <div className="px-3 py-2 text-[12px] text-danger">{error}</div>
            )}
            {!loading && !error && options.length === 0 && (
              <div className="px-3 py-2 text-[12px] text-muted">这段时间没有调用过模型</div>
            )}

            {!loading &&
              !error &&
              options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={option.id === value}
                  onClick={() => {
                    onChange(option.id)
                    setOpen(false)
                  }}
                  className={cn(
                    'flex w-full items-baseline justify-between gap-3 px-3 py-1.5 text-left transition-colors hover:bg-soft',
                    option.id === value && 'bg-soft'
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] text-ink-2">
                      {modelDisplayName(option.id)}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-muted-2">
                      {option.id}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[11px] text-ink-2 tabular">
                      {formatCredits(option.cost)}
                    </span>
                    <span className="block text-[10px] text-muted-2 tabular">
                      {formatInt(option.requests)} 次
                    </span>
                  </span>
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}
