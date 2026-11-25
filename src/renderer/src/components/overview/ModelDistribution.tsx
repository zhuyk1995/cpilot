import { displayModelName, type ModelCatalog } from '@shared/api'
import type { ModelCost } from '../../types'
import { formatCredits } from '../../lib/format'
import { Card } from '../ui/Card'

const BAR_COLORS = ['#C25A31', '#3D7A6B', '#2B2721']

export function ModelDistribution({
  models,
  catalog
}: {
  models: ModelCost[]
  catalog?: ModelCatalog | null
}) {
  const max = Math.max(...models.map((model) => model.amount))

  return (
    <Card className="px-5 py-5">
      <div className="flex items-center justify-between">
        <h3 className="text-[14px] font-semibold text-ink">模型消耗分布</h3>
        <span className="text-[12px] text-muted">近 30 天</span>
      </div>

      <div className="mt-5 space-y-4">
        {models.map((model, index) => (
          <div key={model.name}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-[13px] text-ink-2" title={model.name}>
                {displayModelName(model.name, catalog)}
              </span>
              <span className="shrink-0 text-[12.5px] text-muted tabular">{formatCredits(model.amount)}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-track">
              <div
                className="h-full min-w-[6px] rounded-full"
                style={{
                  width: `${Math.max((model.amount / max) * 100, 1.2)}%`,
                  backgroundColor: BAR_COLORS[index % BAR_COLORS.length]
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}