import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/format'

type Variant = 'primary' | 'outline' | 'ghost' | 'danger'
type Size = 'sm' | 'md'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  iconLeft?: ReactNode
  iconRight?: ReactNode
}

const VARIANT_CLASS: Record<Variant, string> = {
  primary: 'bg-ink text-canvas hover:bg-ink-hover',
  outline: 'bg-card text-ink border border-line hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-hover',
  // 不可逆操作：只染文字与描边，不用实心红，避免误触
  danger: 'bg-card text-danger border border-danger-line hover:bg-danger-soft'
}

const SIZE_CLASS: Record<Size, string> = {
  /** 卡片/设置行里的次级动作：32px 高，和 13px 的文字、36px 的行高同一节奏 */
  sm: 'h-8 px-3.5 text-[12px]',
  md: 'h-10 px-5 text-[13px]'
}

export function Button({
  variant = 'primary',
  size = 'md',
  iconLeft,
  iconRight,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange/30 disabled:pointer-events-none disabled:opacity-50',
        VARIANT_CLASS[variant],
        SIZE_CLASS[size],
        className
      )}
      {...rest}
    >
      {iconLeft}
      {children}
      {iconRight}
    </button>
  )
}