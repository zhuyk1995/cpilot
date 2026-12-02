import { modelDisplayName } from '@shared/model-name'
import type { ModelCost } from '../../types'
import { formatCredits } from '../../lib/format'
import { Card } from '../ui/Card'

/**
 * 只用三种色：第一名品牌橙、第二名青绿，其余统一中性色。
 * 之前按 3 色循环，第 4、5 名又回到「正文色」，深色下像几颗散落的白点。
 * 全部用语义变量，深浅色自动跟随。
 */
const RANK_COLORS = ['var(--color-orange)', 'var(--color-teal)', 'var(--color-muted-2)']

export function ModelDistribution({ models }: { models: ModelCost[] }) {
  const max = models.length > 0 ? Math.max(...models.map((model) => model.amount)) : 0

  return (
    <Card className="flex flex-col px-4 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-ink">模型消耗分布</h3>
        <span className="text-[11px] text-muted">近 30 天</span>
      </div>

      {models.length === 0 ? (
        <div className="mt-4 grid flex-1 place-items-center text-[12px] text-muted-2">
          近 30 天没有模型消耗
        </div>
      ) : (
        <div className="mt-4 space-y-3.5">
          {models.map((model, index) => (
            <div key={model.name}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[12px] text-ink-2" title={model.name}>
                  {modelDisplayName(model.name)}
                </span>
                <span className="shrink-0 text-[11px] text-muted tabular">
                  {formatCredits(model.amount)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-track">
                <div
                  className="h-full min-w-[4px] rounded-full"
                  style={{
                    width: `${max > 0 ? Math.max((model.amount / max) * 100, 1.5) : 0}%`,
                    backgroundColor: RANK_COLORS[Math.min(index, RANK_COLORS.length - 1)]
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
