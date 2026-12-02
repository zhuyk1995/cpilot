import { useState } from 'react'
import type { CostPoint } from '../../types'
import { CREDIT_UNIT, formatCredits } from '../../lib/format'
import { Card } from '../ui/Card'

const WIDTH = 1000
const HEIGHT = 300
const DAY = 86_400_000

/**
 * 刻度：先按峰值取一个「好读的步长」（1/2/5 × 10^n），再向上取整到步长的整数倍。
 * 这样 1173 的峰值得到 1500/1000/500，0.28 的峰值得到 0.3/0.2/0.1，
 * 不会像固定 1100 刻度那样把小额数据压成一条贴底的直线。
 */
function niceScale(peak: number): { max: number; ticks: number[] } {
  if (!Number.isFinite(peak) || peak <= 0) return { max: 1, ticks: [] }
  const raw = peak / 3
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const step =
    (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) *
    magnitude
  const max = Math.ceil(peak / step) * step
  const ticks: number[] = []
  for (let value = max; value > 0 && ticks.length < 3; value -= step) ticks.push(value)
  return { max, ticks }
}

/** 第 index 天对应的日期（以数据里的 updatedAt 为最后一天） */
function dayLabel(index: number, count: number, updatedAt?: string): string {
  const parsed = updatedAt ? new Date(updatedAt) : new Date()
  const end = Number.isNaN(parsed.getTime()) ? new Date() : parsed
  const date = new Date(end.getTime() - (count - 1 - index) * DAY)
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function CostChart({
  series,
  total,
  updatedAt
}: {
  series: CostPoint[]
  total: number
  updatedAt?: string
}) {
  const [hover, setHover] = useState<number | null>(null)

  const count = series.length
  const peak = count > 0 ? Math.max(...series.map((point) => point.amount)) : 0
  const { max, ticks } = niceScale(peak)
  const isEmpty = peak <= 0

  const toX = (index: number): number => (count > 1 ? (index / (count - 1)) * WIDTH : WIDTH / 2)
  const toY = (amount: number): number => (1 - amount / max) * HEIGHT

  const linePath = series
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'}${toX(index).toFixed(1)} ${toY(point.amount).toFixed(1)}`
    )
    .join(' ')
  const areaPath = `${linePath} L${WIDTH} ${HEIGHT} L0 ${HEIGHT} Z`

  const active = hover !== null ? series[hover] : undefined
  const activeY = active ? toY(active.amount) : 0
  const xPercent = hover !== null && count > 1 ? (hover / (count - 1)) * 100 : 0

  return (
    <Card className="flex flex-col px-4 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-ink">近 30 天费用</h3>
        <span className="text-[11px] text-muted tabular">
          合计 {formatCredits(total)} {CREDIT_UNIT}
        </span>
      </div>

      <div className="mt-4 flex gap-3">
        {/* Y 轴：只标两条参考线，免得太密 */}
        <div className="relative h-[150px] w-10 shrink-0">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2 text-[10px] leading-none text-muted-2 tabular"
              style={{ top: `${((1 - tick / max) * 100).toFixed(2)}%` }}
            >
              {formatCredits(tick)}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="relative h-[150px] cursor-crosshair"
            onMouseMove={(event) => {
              if (count === 0) return
              const rect = event.currentTarget.getBoundingClientRect()
              const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1)
              setHover(Math.round(ratio * Math.max(count - 1, 0)))
            }}
            onMouseLeave={() => setHover(null)}
          >
            {ticks.map((tick) => (
              <div
                key={tick}
                className="absolute inset-x-0 border-t border-line-soft"
                style={{ top: `${((1 - tick / max) * 100).toFixed(2)}%` }}
              />
            ))}
            <div className="absolute inset-x-0 bottom-0 border-t border-line-soft" />

            {isEmpty ? (
              <div className="absolute inset-0 grid place-items-center text-[12px] text-muted-2">
                近 30 天还没有消耗
              </div>
            ) : (
              <>
                <svg
                  viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="cost-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-orange)" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="var(--color-orange)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  <path d={areaPath} fill="url(#cost-area)" />
                  <path
                    d={linePath}
                    fill="none"
                    stroke="var(--color-orange)"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {hover !== null && active && (
                  <>
                    <div
                      className="pointer-events-none absolute inset-y-0 w-px bg-line"
                      style={{ left: `${xPercent}%` }}
                    />
                    <div
                      className="pointer-events-none absolute h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange ring-2 ring-card"
                      style={{
                        left: `${xPercent}%`,
                        top: `${(activeY / HEIGHT) * 100}%`
                      }}
                    />
                    <div
                      className="pointer-events-none absolute z-10 whitespace-nowrap rounded-[8px] bg-toast px-2 py-1 text-[11px] leading-4 text-toast-ink shadow-float tabular"
                      style={{
                        left: `${Math.min(Math.max(xPercent, 14), 86)}%`,
                        top: `calc(${(activeY / HEIGHT) * 100}% - 10px)`,
                        transform: 'translate(-50%, -100%)'
                      }}
                    >
                      {dayLabel(hover, count, updatedAt)} · {formatCredits(active.amount)}{' '}
                      {CREDIT_UNIT}
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          {/* X 轴只给三个锚点，够定位又不吵 */}
          <div className="mt-2 flex justify-between text-[10px] leading-none text-muted-2 tabular">
            <span>{count > 0 ? dayLabel(0, count, updatedAt) : '—'}</span>
            <span>{count > 2 ? dayLabel(Math.floor((count - 1) / 2), count, updatedAt) : ''}</span>
            <span>{count > 0 ? dayLabel(count - 1, count, updatedAt) : '—'}</span>
          </div>
        </div>
      </div>
    </Card>
  )
}
