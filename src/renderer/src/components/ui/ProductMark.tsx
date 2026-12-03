/**
 * 产品标记：钥匙孔。
 *
 * 抽成共用组件是因为标题栏和首启向导都要用，两处各画一遍很容易一边改了另一边还是旧的。
 */
export function ProductMark({ size = 17, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-orange ${className}`}
    >
      <circle cx="8" cy="5.2" r="3.7" fill="currentColor" />
      <path
        d="M6.85 7.5 6 12.1q-.16 1 .82 1h2.36q.98 0 .82-1L9.15 7.5Z"
        fill="currentColor"
      />
    </svg>
  )
}
