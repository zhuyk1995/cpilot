import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { ChangelogEntry } from '@shared/changelog'
import { Button } from '../ui/Button'

/**
 * 更新日志与「本次更新内容」共用的弹窗外框。
 * 和 UpdateDialog 一样走 portal：标题栏是自绘的拖拽区，弹窗必须盖在它外面。
 */
function Frame({
  title,
  meta,
  onClose,
  footer,
  children
}: {
  title: string
  meta?: string
  onClose: () => void
  footer: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim px-6" onClick={onClose}>
      <div
        className="flex max-h-[80vh] w-full max-w-[520px] flex-col overflow-hidden rounded-card border border-line bg-card shadow-float"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <div className="text-[16px] font-semibold tracking-tight text-ink">{title}</div>
            {meta && <div className="mt-1 break-all text-[12px] leading-relaxed text-muted">{meta}</div>}
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="-mr-1 -mt-1 shrink-0 rounded-full p-1.5 text-muted transition-colors hover:bg-hover"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5">{children}</div>

        <div className="mt-1 flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          {footer}
        </div>
      </div>
    </div>,
    document.body
  )
}

/**
 * 说明正文：`- ` 开头的行按条目排版，并给换行后的文字留出悬挂缩进。
 * 之前整段用 pre-wrap 直接输出，长条目折行后会顶到最左边，整块看起来像没对齐。
 */
function Notes({ text }: { text: string }) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  return (
    <div className="text-[13px] leading-[1.8] text-ink-2">
      {lines.map((line, index) =>
        line.startsWith('- ') ? (
          <div key={index} className="relative pl-3.5">
            <span className="absolute left-0 text-muted-2" aria-hidden="true">
              ·
            </span>
            {line.slice(2)}
          </div>
        ) : (
          <p key={index} className="whitespace-pre-wrap">
            {line}
          </p>
        )
      )}
    </div>
  )
}

/** 历史版本说明：设置页「版本 · 更新日志」打开 */
export function ChangelogDialog({
  entries,
  onClose
}: {
  entries: ChangelogEntry[]
  onClose: () => void
}) {
  return (
    <Frame
      title="更新日志"
      meta={entries.length > 0 ? `共 ${entries.length} 个版本，最新的在最上面` : undefined}
      onClose={onClose}
      footer={
        <Button variant="outline" size="sm" onClick={onClose}>
          关闭
        </Button>
      }
    >
      {entries.length === 0 ? (
        <p className="pb-4 text-[12px] text-muted">暂时没有更新记录。</p>
      ) : (
        <div className="divide-y divide-line pb-3">
          {entries.map((entry, index) => (
            <section key={`${entry.version}-${entry.date}-${index}`} className="py-3.5 first:pt-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="font-mono text-[12px] text-ink">{entry.version}</span>
                {entry.title && <span className="text-[13px] font-semibold text-ink">{entry.title}</span>}
                {entry.date && <span className="text-[11px] text-muted-2 tabular">{entry.date}</span>}
                {index === 0 && (
                  <span className="rounded-[4px] border border-orange/40 px-1.5 py-[1px] text-[11px] text-orange">
                    最新
                  </span>
                )}
              </div>
              <div className="mt-1.5">
                <Notes text={entry.notes || '（这一版没有写说明）'} />
              </div>
            </section>
          ))}
        </div>
      )}
    </Frame>
  )
}

/**
 * 更新后首次启动弹一次；关掉即记为已读。
 * 开发快照（0.1.0-dev.xxx）的版本串太长，不拿来当「从哪版更新」的说明；
 * 正式版本（0.1.5 这种）才展示来源版本。
 */
function sourceMeta(from: string, version: string): string {
  const meaningful = from.trim() !== '' && !/^\d+(\.\d+)*-(dev|alpha|beta|rc)/i.test(from.trim())
  return meaningful ? `从 ${from} 更新到 ${version}` : `当前版本 ${version}`
}

/** 更新后首次启动弹一次；关掉即记为已读 */
export function WhatsNewDialog({
  version,
  from,
  entry,
  onClose
}: {
  version: string
  from: string
  entry: ChangelogEntry
  onClose: () => void
}) {
  return (
    <Frame
      title="本次更新内容"
      meta={sourceMeta(from, version)}
      onClose={onClose}
      footer={
        <Button size="sm" onClick={onClose}>
          知道了
        </Button>
      }
    >
      <div className="pb-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          {entry.title && <span className="text-[13px] font-semibold text-ink">{entry.title}</span>}
          {entry.date && <span className="text-[11px] text-muted-2 tabular">{entry.date}</span>}
        </div>
        <div className="mt-2">
          <Notes text={entry.notes || '这一版没有写更新说明。'} />
        </div>
      </div>
    </Frame>
  )
}
