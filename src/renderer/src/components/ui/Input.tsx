import type { InputHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/format'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  rightSlot?: ReactNode
}

export function Input({ className, rightSlot, ...rest }: InputProps) {
  return (
    <div className="relative">
      <input
        className={cn(
          'h-10 w-full rounded-xl border border-line bg-cream px-3.5 text-[13px] text-ink',
          'placeholder:text-muted-2 outline-none transition-shadow',
          'focus:border-orange focus:ring-[3px] focus:ring-orange/15',
          rightSlot ? 'pr-11' : undefined,
          className
        )}
        {...rest}
      />
      {rightSlot ? (
        <div className="absolute inset-y-0 right-1.5 flex items-center">{rightSlot}</div>
      ) : null}
    </div>
  )
}