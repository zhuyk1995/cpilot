import { Check } from 'lucide-react'

interface ToastProps {
  message: string
}

export function Toast({ message }: ToastProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-6 z-50 flex justify-center">
      <div className="animate-toast-in flex items-center gap-2 rounded-full bg-toast px-4 py-2.5 text-[13px] text-toast-ink shadow-float">
        <Check size={14} strokeWidth={2.5} className="text-toast-ink/90" />
        <span>{message}</span>
      </div>
    </div>
  )
}