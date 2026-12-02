import { cn } from '../../lib/format'

interface Option<T extends string> {
  value: T
  label: string
}

interface SegmentedProps<T extends string> {
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className
}: SegmentedProps<T>) {
  return (
    <div className={cn('inline-flex items-center rounded-full bg-track p-1', className)}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              'h-7 rounded-full px-3.5 text-[12px] transition-colors',
              active
                ? 'bg-card font-semibold text-ink shadow-seg'
                : 'font-medium text-muted hover:text-ink-2'
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}