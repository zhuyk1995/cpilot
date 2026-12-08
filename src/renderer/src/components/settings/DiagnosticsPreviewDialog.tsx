import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { FileText, X } from 'lucide-react'
import { Button, IconButton } from '../ui/Button'

/**
 * 诊断包预览：导出前让用户看清「这个包里到底有什么」。
 *
 * 为什么必须先看清单再导出：诊断包会离开本机发给管理员，
 * 用户有权在文件生成之前知道里面装了什么。只在导出后说「已保存」等于事后通知。
 *
 * 清单本身不含内容，只是包内路径——把日志文件名、探测结果、环境摘要摆出来，
 * 用户一眼能判断「有没有我不想给出去的东西」。
 */

export interface DiagnosticsPreview {
  fileName: string
  included: string[]
  warnings: string[]
  bytes: number
}

/** 把包内路径翻译成人话：用户看不懂 logs/app-2026-12-08.log 是什么 */
function describe(path: string): { label: string; hint: string } {
  if (path === 'README.txt') return { label: 'README.txt', hint: '说明：这个包包含什么、不含什么' }
  if (path === 'summary.json') return { label: 'summary.json', hint: '环境摘要：版本、系统、设备编号、网关地址' }
  if (path === 'report.json') return { label: 'report.json', hint: '探测结果：装没装、配置在哪、有没有报错' }
  if (path.startsWith('logs/')) {
    const name = path.slice('logs/'.length)
    return { label: name, hint: '应用日志（密钥、邮箱、手机号、用户名已脱敏）' }
  }
  return { label: path, hint: '' }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function DiagnosticsPreviewDialog({
  preview,
  busy,
  onCancel,
  onConfirm
}: {
  preview: DiagnosticsPreview
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel, busy])

  const logCount = preview.included.filter((path) => path.startsWith('logs/')).length

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim px-6"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-[600px] flex-col overflow-hidden rounded-card border border-line bg-card shadow-float"
        role="dialog"
        aria-modal="true"
        aria-label="诊断包内容预览"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <div className="text-[16px] font-semibold tracking-tight text-ink">导出前确认内容</div>
            <div className="mt-1 text-[12px] leading-relaxed text-muted">
              共 {preview.included.length} 个文件
              {logCount > 0 ? `（含 ${logCount} 份日志）` : ''}，约 {formatBytes(preview.bytes)}
            </div>
          </div>
          <IconButton
            size="sm"
            variant="quiet"
            label="关闭"
            className="-mr-1 -mt-1"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={16} />
          </IconButton>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
          <div className="rounded-card border border-line-soft bg-soft/40 px-3.5 py-3">
            <div className="text-[12px] font-medium text-ink-2">已自动脱敏</div>
            <p className="mt-1 text-[12px] leading-[1.7] text-muted">
              密钥只保留首尾几位、邮箱与手机号打码、路径中的用户名替换为 &lt;user&gt;。
              不包含应用配置文件正文、密钥明文、登录凭证与对话记录。
            </p>
          </div>

          {preview.warnings.length > 0 && (
            <div className="mt-3 rounded-card border border-warn-line bg-warn-soft px-3.5 py-3">
              <div className="text-[12px] font-medium text-ink">自检发现 {preview.warnings.length} 处疑似敏感内容</div>
              <ul className="mt-1 space-y-0.5">
                {preview.warnings.map((warning) => (
                  <li key={warning} className="break-all text-[12px] leading-[1.7] text-ink-2">
                    {warning}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[12px] leading-[1.7] text-muted">
                建议先不导出，把上面这些文件的内容告诉管理员，由他们判断是否需要调整脱敏规则。
              </p>
            </div>
          )}

          <div className="mt-4 text-[12px] font-medium text-muted-2">包内文件</div>
          <ul className="mt-2 space-y-2">
            {preview.included.map((path) => {
              const info = describe(path)
              return (
                <li key={path} className="flex gap-2.5">
                  <FileText size={14} className="mt-[3px] shrink-0 text-muted-2" />
                  <div className="min-w-0">
                    <div className="break-all text-[13px] font-medium text-ink">{info.label}</div>
                    {info.hint && (
                      <div className="mt-0.5 text-[12px] leading-[1.6] text-muted">{info.hint}</div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3.5">
          <span className="text-[12px] text-muted-2">{preview.fileName}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onCancel} disabled={busy}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={onConfirm} disabled={busy}>
              {busy ? '正在保存…' : '选择位置并保存'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
