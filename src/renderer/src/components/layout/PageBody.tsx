import type { ReactNode } from 'react'
import { cn } from '../../lib/format'

/**
 * 页面版心：概览、设置、应用详情共用同一个左边缘。
 *
 * 之前三个页面分别是 1040 / 900 / 720，窗口一换页内容的左边缘就横向跳一下，
 * 视觉上像「页面没对齐」。统一宽度后，换页时标题始终落在同一列；
 * 设置页读的是成段文字，用 narrow 收一档，但仍然是左对齐，不额外居中。
 */
export function PageBody({
  children,
  narrow = false,
  className
}: {
  children: ReactNode
  narrow?: boolean
  className?: string
}) {
  return (
    <div
      className={cn('mx-auto w-full', narrow ? 'max-w-[760px]' : 'max-w-[920px]', className)}
    >
      {children}
    </div>
  )
}
