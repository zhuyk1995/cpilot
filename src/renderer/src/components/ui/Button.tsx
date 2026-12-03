import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/format'

type Variant = 'primary' | 'outline' | 'ghost' | 'danger'
/**
 * 三档尺寸就是全站按钮的全部档位：
 *   xs 28px —— 表格行、卡片角标旁的轻动作
 *   sm 32px —— 卡片/设置行里的次级动作
 *   md 40px —— 页面主行动（登录、安装、保存）
 * 局部需要更宽就加 className 改宽度，高度与字号不要另起一套。
 */
type Size = 'xs' | 'sm' | 'md'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  iconLeft?: ReactNode
  iconRight?: ReactNode
}

const VARIANT_CLASS: Record<Variant, string> = {
  primary: 'bg-ink text-canvas hover:bg-ink-hover',
  outline: 'bg-card text-ink border border-line hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-hover hover:text-ink',
  // 不可逆操作：只染文字与描边，不用实心红，避免误触
  danger: 'bg-card text-danger border border-danger-line hover:bg-danger-soft'
}

const SIZE_CLASS: Record<Size, string> = {
  xs: 'h-7 gap-1 rounded-lg px-2.5 text-[12px]',
  /** 卡片/设置行里的次级动作：32px 高，和 13px 的文字、36px 的行高同一节奏 */
  sm: 'h-8 gap-1.5 px-3.5 text-[12px]',
  md: 'h-10 gap-1.5 px-5 text-[13px]'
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
        'inline-flex items-center justify-center rounded-full font-medium transition-colors',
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

/**
 * 只有图标的方形按钮：打开、更多、关闭这类。
 * 单独成组件是为了让「32×32、圆形、语义色」只定义一次——之前这类按钮散在
 * 五个文件里，各写了一套尺寸。
 */
interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'outline' | 'ghost'
  size?: 'sm' | 'md'
  /** 无障碍名，同时作为 title；图标本身不承担语义 */
  label: string
}

const ICON_SIZE: Record<'sm' | 'md', string> = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8'
}

export function IconButton({
  variant = 'outline',
  size = 'md',
  label,
  className,
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'grid shrink-0 place-items-center rounded-full transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange/30 disabled:pointer-events-none disabled:opacity-50',
        VARIANT_CLASS[variant],
        ICON_SIZE[size],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
