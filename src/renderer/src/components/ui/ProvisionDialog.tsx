import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { Button, IconButton } from './Button'

/**
 * 「打开前检测」的二次确认：应用还没写入平台密钥时，问一次再写。
 *
 * 为什么不在后台静默写：写配置会改动本机其它应用的设置文件，
 * 必须让用户知道自己同意了这件事；确认本身就是授权。
 */
export function ProvisionDialog({
  label,
  model,
  busy,
  onCancel,
  onConfirm
}: {
  label: string
  /** 将要写入的模型；为空表示这次只写密钥 */
  model?: string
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
  }, [busy, onCancel])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim px-6"
      onClick={() => {
        if (!busy) onCancel()
      }}
    >
      <div
        className="flex w-full max-w-[460px] flex-col overflow-hidden rounded-card border border-line bg-card shadow-float"
        role="dialog"
        aria-modal="true"
        aria-label="写入平台密钥"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4">
          <div className="min-w-0">
            <div className="text-[16px] font-semibold tracking-tight text-ink">
              要把平台密钥写入 {label} 吗？
            </div>
            <div className="mt-1 text-[12px] leading-relaxed text-muted">
              检测到 {label} 还没配置本机密钥；写入后打开即可直接用平台额度。
            </div>
          </div>
          <IconButton
            size="sm"
            variant="quiet"
            label="关闭"
            className="-mr-1 -mt-1"
            onClick={onCancel}
            disabled={busy}
          >
            <X size={16} />
          </IconButton>
        </div>

        <div className="px-5 pb-1">
          <ul className="space-y-2 text-[13px] leading-[1.75] text-ink-2">
            <li className="flex gap-2">
              <span className="mt-[7px] h-[3px] w-[3px] shrink-0 rounded-full bg-muted-2" />
              <span>会写入网关地址与平台签发的密钥，只改这一处受管配置。</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-[3px] w-[3px] shrink-0 rounded-full bg-muted-2" />
              <span>写入前会备份原文件，失败会自动还原；已运行的实例可能需要重启才生效。</span>
            </li>
            {model && (
              <li className="flex gap-2">
                <span className="mt-[7px] h-[3px] w-[3px] shrink-0 rounded-full bg-muted-2" />
                <span>
                  会把默认模型设为 <span className="font-mono">{model}</span>
                  （按「写代码 / 通用对话 / 快、便宜优先」的偏好挑选）。
                </span>
              </li>
            )}
          </ul>
        </div>

        <div className="mt-3 flex justify-end gap-2 border-t border-line-soft px-5 py-3.5">
          <Button size="sm" variant="outline" onClick={onCancel} disabled={busy}>
            取消
          </Button>
          <Button size="sm" onClick={onConfirm} disabled={busy}>
            {busy ? '写入中…' : '写入并打开'}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
