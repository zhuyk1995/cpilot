interface ProgressBarProps {
  /** 0 ~ 100 */
  percent: number
  className?: string
}

/** 细进度条：下载/解压这类长任务的统一呈现 */
export function ProgressBar({ percent, className = '' }: ProgressBarProps) {
  const value = Math.max(0, Math.min(100, percent))

  return (
    <div
      className={`h-[5px] w-full overflow-hidden rounded-full bg-[#EDE7DC] ${className}`}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-teal transition-[width] duration-300"
        style={{ width: `${value}%` }}
      />
    </div>
  )
}
