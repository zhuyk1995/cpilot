import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { DownloadProgress, UpdateCheckResult } from '@shared/update'
import { Button } from '../ui/Button'
import { ProgressBar } from '../ui/ProgressBar'
import { failureText } from '../../lib/error-copy'

interface UpdateDialogProps {
  result: UpdateCheckResult
  onClose: () => void
}

function formatBytes(bytes: number): string {
  if (!bytes) return '未知大小'
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(0)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDate(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`
}

/**
 * 更新弹窗：只做「下载 → 拉起安装器」，不做静默替换。
 * 下载进度由主进程推送（update:progress），这里只负责呈现。
 */
export function UpdateDialog({ result, onClose }: UpdateDialogProps) {
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const version = result.release?.version ?? ''
  const notes = result.release?.notes?.trim() ?? ''

  useEffect(() => {
    const api = window.cpilot?.update
    if (!api) return
    return api.onProgress((next) => {
      setProgress(next)
      if (next.phase === 'failed') {
        setError(failureText(next))
        setBusy(false)
      }
    })
  }, [])

  const start = (): void => {
    const api = window.cpilot?.update
    if (!api) {
      setError('当前为浏览器预览，更新只能在桌面端使用')
      return
    }
    setBusy(true)
    setError('')
    void api
      .download()
      .then(async (downloaded) => {
        if (!downloaded.ok) {
          setError(failureText(downloaded))
          setBusy(false)
          return
        }
        setDone('安装包已就绪，正在启动安装程序…')
        const installed = await api.install()
        setBusy(false)
        setDone(installed.ok ? (installed.message ?? '安装程序已启动') : '')
        if (!installed.ok) setError(failureText(installed))
      })
      .catch((failure: unknown) => {
        console.warn('[renderer] update download failed', failure)
        setError(failureText({ ok: false }))
        setBusy(false)
      })
  }

  const percent = progress?.percent ?? 0
  const phaseText =
    progress?.phase === 'verifying'
      ? '正在确认安装包…'
      : progress?.phase === 'downloading'
        ? `下载中 ${percent}%`
        : ''

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim px-6">
      <div
        className="w-full max-w-[440px] overflow-hidden rounded-card bg-card shadow-float"
        role="dialog"
        aria-modal="true"
        aria-label="发现新版本"
      >
        <div className="flex items-start justify-between px-5 pt-4">
          <div>
            <div className="text-[16px] font-semibold tracking-tight text-ink">发现新版本 {version}</div>
            <div className="mt-1 text-[12px] text-muted">
              当前 {result.current}
              {result.asset ? ` · ${formatBytes(result.asset.size)}` : ''}
              {result.release?.publishedAt ? ` · ${formatDate(result.release.publishedAt)}` : ''}
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="-mr-1 -mt-1 rounded-full p-1.5 text-muted transition-colors hover:bg-hover"
          >
            <X size={16} />
          </button>
        </div>

        {notes && (
          <div className="mx-5 mt-3 max-h-[160px] overflow-auto whitespace-pre-wrap rounded-[10px] bg-soft px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
            {notes}
          </div>
        )}

        {busy && (
          <div className="mx-5 mt-4">
            <ProgressBar percent={percent} />
            <div className="mt-1.5 text-[11px] text-muted-2">{phaseText || '准备下载…'}</div>
          </div>
        )}

        {error && <div className="mx-5 mt-3 text-[12px] text-danger">{error}</div>}
        {done && !error && <div className="mx-5 mt-3 text-[12px] text-teal">{done}</div>}

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          {result.release?.pageUrl && (
            <button
              type="button"
              onClick={() => void window.cpilot?.update.openPage()}
              className="mr-auto text-[12px] text-muted underline decoration-line underline-offset-2 hover:text-ink-2"
            >
              查看发布说明
            </button>
          )}
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            稍后
          </Button>
          <Button size="sm" onClick={start} disabled={busy || !result.asset}>
            {busy ? '下载中…' : '下载并安装'}
          </Button>
        </div>
      </div>
    </div>
  )
}
