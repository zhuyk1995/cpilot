interface ToggleProps {
  on: boolean
  onChange?: (next: boolean) => void
  disabled?: boolean
  label: string
}

/** 统一开关控件：详情页的可选项、设置页的开机自启共用 */
export function Toggle({ on, onChange, disabled, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!on)}
      className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors ${
        on ? 'bg-teal' : 'bg-[#D8D2C6]'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <span
        className={`absolute h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
          on ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  )
}
