/**
 * 趋势图的多序列选择：把「按应用逐日消耗」压成最多 N 条。
 *
 * 为什么不是全部画出来：六个应用六条线，颜色分不清、图例占满一行。
 * 规则：按总额取前 N；剩下的逐日和合成「其他」——
 * 「其他」必须保留，否则总量对不上，会被误读成「只有这几个应用在花钱」。
 *
 * 放在 shared 而不是组件里：这段是纯计算，边界（空序列、长度不一致、恰好 N 条）
 * 必须能单测。
 */

export interface SeriesInput {
  value: string
  cost: number
  series?: number[]
}

export interface SeriesOutput {
  id: string
  points: number[]
}

export const MAX_SERIES = 3
/** 折叠项的 id，界面据此显示「其他」 */
export const OTHER_ID = 'other'

export function pickSeries(sources: SeriesInput[], dayCount: number): SeriesOutput[] {
  const usable = sources.filter((item) => item.value && (item.series?.length ?? 0) > 0)
  if (usable.length === 0) return []
  // 两个分支都要按 dayCount 对齐：序列比主趋势长会把线画到画布外
  const clamp = (values: number[] | undefined): number[] =>
    Array.from({ length: dayCount }, (_, index) => values?.[index] ?? 0)

  if (usable.length <= MAX_SERIES) {
    return usable.map((item) => ({ id: item.value, points: clamp(item.series) }))
  }

  const top = usable.slice(0, MAX_SERIES)
  const rest = usable.slice(MAX_SERIES)
  // 长度以主序列为准：某条应用线短了按 0 补，长了截断，保证叠加时等长
  const otherPoints = Array.from({ length: dayCount }, (_, index) =>
    rest.reduce((sum, item) => sum + (item.series?.[index] ?? 0), 0)
  )
  return [
    ...top.map((item) => ({ id: item.value, points: clamp(item.series) })),
    { id: OTHER_ID, points: otherPoints }
  ]
}
