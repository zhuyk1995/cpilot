import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/format'

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-card border border-line bg-card shadow-card', className)}
      {...rest}
    />
  )
}