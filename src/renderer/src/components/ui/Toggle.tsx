import { cn } from '../../lib/format'

interface ToggleProps {
  on: boolean
  onChange?: (next: boolean) => void
  disabled?: boolean
  label: string
}

/**
 * 统一开关控件：详情页的可选项、设置页的两处开关共用。
 *
 * 尺寸取 40×24、滑块 20（2px 内边距）——落在 4px 网格上，和 18px 图标、32px 按钮同一节奏；
 * 之前的 38×22 是 macOS 的比例，但和本项目的尺寸体系对不上，并排看会小一号。
 * 视觉高度 24，命中区用伪元素撑到 44 高（触屏/鼠标都不用瞄准），不占布局。
 */
export function Toggle({ on, onChange, disabled, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!on)}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors',
        'before:absolute before:inset-x-[-2px] before:inset-y-[-10px] before:content-[""]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange/40',
        on ? 'bg-teal hover:bg-teal-dark' : 'bg-idle hover:bg-off',
        disabled && 'cursor-not-allowed opacity-50'
      )}
    >
      <span
        className={cn(
          'absolute h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ease-out',
          on ? 'translate-x-[18px]' : 'translate-x-[2px]'
        )}
      />
    </button>
  )
}
