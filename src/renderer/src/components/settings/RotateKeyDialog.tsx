import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { Button, IconButton } from '../ui/Button'

/**
 * 密钥轮换的二次确认。
 *
 * 为什么要独立弹窗而不是行内「确认？」：
 *   这个操作一执行，旧密钥立刻失效、所有应用当场断掉，还会占用平台每分钟 10 次的配额。
 *   行内两态按钮（点一次变「确认？」）在设置页这种纵向长列表里很容易被误点，
 *   而且没有地方写清后果。弹窗能把「会发生什么」讲明白，也能放一个明确的取消。
 *
 * 不做输入框校验式的强确认（让用户打字）：这个操作可恢复（重新登录即可取回新 Key），
 * 不属于不可逆的数据删除，过度设障会让真正需要轮换的人放弃。
 */
export function RotateKeyDialog({
  keyTail,
  busy,
  onCancel,
  onConfirm
}: {
  /** 当前密钥尾号，让用户确认「换的是这一把」 */
  keyTail?: string
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // 执行中不允许 Esc 关掉：请求已经发出，关掉弹窗只会让用户看不到结果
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
        className="flex w-full max-w-[480px] flex-col overflow-hidden rounded-card border border-line bg-card shadow-float"
        role="dialog"
        aria-modal="true"
        aria-label="重新生成密钥"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <div className="text-[16px] font-semibold tracking-tight text-ink">重新生成密钥</div>
            <div className="mt-1 text-[12px] leading-relaxed text-muted">
              当前密钥{keyTail ? `（尾号 ${keyTail}）` : ''}会立即失效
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
              <span>新密钥会写进本机，并自动更新已接入的应用配置。</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-[3px] w-[3px] shrink-0 rounded-full bg-muted-2" />
              <span>
                正在运行的应用需要重启才会读到新密钥；不重启会继续用旧密钥，从而请求失败。
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-[3px] w-[3px] shrink-0 rounded-full bg-muted-2" />
              <span>
                如果别处（其他电脑、脚本、CI）也在用这把密钥，它们会一起失效，需要各自更新。
              </span>
            </li>
          </ul>
        </div>

        <div className="mt-3 flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          <Button variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            取消
          </Button>
          <Button size="sm" onClick={onConfirm} disabled={busy}>
            {busy ? '正在重新生成…' : '确认重新生成'}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
