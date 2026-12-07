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
  variant?: 'primary' | 'outline' | 'ghost' | 'quiet'
  size?: 'sm' | 'md'
  /** 无障碍名，同时作为 title；图标本身不承担语义 */
  label: string
}

const ICON_SIZE: Record<'sm' | 'md', string> = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8'
}

/** quiet：对话框角上的关闭键，比 ghost 弱一档（灰字，hover 才出现底色） */
const ICON_VARIANT_CLASS: Record<'primary' | 'outline' | 'ghost' | 'quiet', string> = {
  primary: VARIANT_CLASS.primary,
  outline: VARIANT_CLASS.outline,
  ghost: VARIANT_CLASS.ghost,
  quiet: 'text-muted hover:bg-hover hover:text-ink'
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
        ICON_VARIANT_CLASS[variant],
        ICON_SIZE[size],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/**
 * 文字动作：列表行、详情状态行、弹窗脚注里的「重新检测 / 检查更新 / 去处理」这类。
 * 它们不该长成实心胶囊，但也不该每处手写一遍 hover、禁用态和焦点环——所以按
 * 「语义强度」收成九个固定样式，新增文字动作时先看有没有现成的。
 */
type TextVariant =
  /** 行内弱动作：灰字，hover 变深，无底色 */
  | 'quiet'
  /** 行内弱动作 + 浅底：成对出现的第二个动作（更新日志 / 检查更新） */
  | 'quietSoft'
  /** 页头右侧的刷新、时间戳：胶囊浅底，比 quiet 更不抢眼 */
  | 'quietPill'
  /** 主色文字动作：自动配置、去处理、获取模型列表 */
  | 'accent'
  /** 主色文字 + 浅底：需要一点强调的可点动作 */
  | 'accentSoft'
  /** 状态：有可用更新（设置行，灰底 hover） */
  | 'warnSoft'
  /** 状态：有可用更新（标题栏胶囊，带描边） */
  | 'badgeWarn'
  /** 下划线链接：弱化到几乎像正文（查看发布说明） */
  | 'linkMuted'
  /** 下划线 + 继承当前文字色：错误提示里的「重试」 */
  | 'linkInherit'

const TEXT_VARIANT_CLASS: Record<TextVariant, string> = {
  quiet: 'rounded-md text-[12px] text-muted hover:text-ink',
  quietSoft: 'rounded-md px-1.5 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink',
  quietPill: '-mr-2 rounded-full px-2.5 py-1.5 text-[12px] text-muted-2 hover:bg-ink/5 hover:text-ink-2',
  accent: 'rounded-md text-[12px] text-orange hover:opacity-70',
  accentSoft: 'rounded-md px-1.5 py-0.5 text-[12px] font-medium text-orange hover:bg-orange/10',
  warnSoft: 'rounded-md px-1.5 py-0.5 text-[12px] font-medium text-warn hover:bg-warn-soft hover:text-orange',
  badgeWarn:
    'h-6 rounded-full border border-warn-line/80 bg-warn-soft px-2.5 text-[11px] font-medium text-warn hover:border-orange/50 hover:text-orange',
  linkMuted: 'text-[12px] text-muted underline decoration-line underline-offset-2 hover:text-ink-2',
  linkInherit: 'text-[12px] underline underline-offset-2 hover:opacity-80'
}

interface TextButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: TextVariant
}

export function TextButton({ variant = 'quiet', className, children, ...rest }: TextButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center gap-1.5 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange/30 disabled:pointer-events-none disabled:opacity-50',
        TEXT_VARIANT_CLASS[variant],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
