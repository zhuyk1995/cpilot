import type { CostPoint } from '../../types'
import { CREDIT_UNIT, formatCredits } from '../../lib/format'
import { Card } from '../ui/Card'

const WIDTH = 1000
const HEIGHT = 300
const GRID_LINES = [1000, 500]

export function CostChart({ series, total }: { series: CostPoint[]; total: number }) {
  const peak = Math.max(...series.map((point) => point.amount))
  const max = Math.max(1100, peak * 1.04)

  const toX = (index: number) => (index / (series.length - 1)) * WIDTH
  const toY = (amount: number) => (1 - amount / max) * HEIGHT

  const linePath = series
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${toX(index).toFixed(1)} ${toY(point.amount).toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L${WIDTH} ${HEIGHT} L0 ${HEIGHT} Z`

  return (
    <Card className="px-4 py-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-ink">近 30 天费用</h3>
        <span className="text-[11px] text-muted">合计 {formatCredits(total)} {CREDIT_UNIT}</span>
      </div>

      <div className="mt-4 flex gap-3">
        <div className="relative h-[150px] w-11 shrink-0 text-[11px] text-muted-2">
          {GRID_LINES.map((value) => (
            <span
              key={value}
              className="absolute right-0 -translate-y-1/2 tabular"
              style={{ top: `${((1 - value / max) * 100).toFixed(2)}%` }}
            >
              ${value}
            </span>
          ))}
        </div>

        <div className="relative h-[150px] flex-1">
          {GRID_LINES.map((value) => (
            <div
              key={value}
              className="absolute inset-x-0 border-t border-line-soft"
              style={{ top: `${((1 - value / max) * 100).toFixed(2)}%` }}
            />
          ))}
          <div className="absolute inset-x-0 bottom-0 border-t border-line-soft" />

          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="cost-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-orange)" stopOpacity="0.2" />
                <stop offset="100%" stopColor="var(--color-orange)" stopOpacity="0" />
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
        </div>
      </div>
    </Card>
  )
}
