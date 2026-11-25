import type { ReactNode } from 'react'
import { Info } from 'lucide-react'

interface BannerProps {
  children: ReactNode
  /** 右侧附加内容（如「查看详情」） */
  action?: ReactNode
  tone?: 'info' | 'warn'
  className?: string
}

/** 顶部提示条：用于「某应用正在安装，完成后即可操作」这类跨页状态说明 */
export function Banner({ children, action, tone = 'info', className = '' }: BannerProps) {
  const toneClass =
    tone === 'warn' ? 'bg-[#FBF1EC] text-[#8A4A22]' : 'bg-[#F7F3EB] text-muted'

  return (
    <div
      className={`flex items-start gap-2.5 rounded-[10px] px-3.5 py-3 ${toneClass} ${className}`}
      role="status"
    >
      <Info size={13} strokeWidth={2} className="mt-[2px] shrink-0 opacity-70" />
      <div className="min-w-0 flex-1 text-[12px] leading-relaxed">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
