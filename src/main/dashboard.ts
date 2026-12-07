import type { BalanceDetail, Entitlements } from './api/billing.ts'
import type { LogsQuery, UsageLogPage, UsageQuery, UsageReport } from './api/usage.ts'

import type { DashboardData } from '../shared/api.ts'

export type { DashboardData }

export interface DashboardDeps {
  entitlements: () => Promise<Entitlements>
  balance: () => Promise<BalanceDetail>
  usage: (query: UsageQuery) => Promise<UsageReport>
  logs: (query: LogsQuery) => Promise<UsageLogPage>
  now: () => Date
}

const MICRO = 1_000_000

export function toCredit(micro: number): number {
  return Number((micro / MICRO).toFixed(4))
}

/** 指定时区相对 UTC 的偏移（毫秒）；Asia/Shanghai 恒为 +8，无夏令时 */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(date)

  const pick = (type: string): number => Number(formatted.find((part) => part.type === type)?.value ?? 0)
  const asUtc = Date.UTC(
    pick('year'),
    pick('month') - 1,
    pick('day'),
    pick('hour') % 24,
    pick('minute'),
    pick('second')
  )
  return asUtc - date.getTime()
}

/** 该时区的「今天 00:00」对应的 UTC 时刻 */
export function startOfDay(date: Date, timeZone: string): Date {
  const offset = zoneOffsetMs(date, timeZone)
  const wall = new Date(date.getTime() + offset)
  return new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()) - offset)
}

/** 该时区的「本月 1 日 00:00」对应的 UTC 时刻 */
export function startOfMonth(date: Date, timeZone: string): Date {
  const offset = zoneOffsetMs(date, timeZone)
  const wall = new Date(date.getTime() + offset)
  return new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), 1) - offset)
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(1, Math.ceil((to.getTime() - from.getTime()) / 86_400_000))
}

/**
 * 组装概览数据。
 * 口径约定（见 docs/08）：
 *   - 今日 / 本月按服务端返回的 timezone 自然日切分，不用本机时区
 *   - 今日 Token = prompt + completion，不含 cached（cached 已含在 prompt 内）
 *   - 累计消耗取 balance.consumedMicro；累计 Token/请求数 API 未提供，不编造
 */
export async function buildDashboard(
  deps: DashboardDeps,
  options: { sourceApp?: string } = {}
): Promise<DashboardData> {
  const now = deps.now()
  const entitlements = await deps.entitlements()
  const timezone = entitlements.timezone || 'Asia/Shanghai'
  const to = now.toISOString()
  const todayFrom = startOfDay(now, timezone).toISOString()
  const monthFrom = startOfMonth(now, timezone).toISOString()
  const windowFrom = new Date(now.getTime() - 29 * 86_400_000).toISOString()
  const sourceApp = options.sourceApp

  const [today, month, trend, byModel, byApp, balanceDetail, logs] = await Promise.all([
    deps.usage({ from: todayFrom, to, bucket: 'hour', groupBy: 'none', sourceApp }),
    deps.usage({ from: monthFrom, to, bucket: 'day', groupBy: 'none', sourceApp }),
    deps.usage({ from: windowFrom, to, bucket: 'day', groupBy: 'none', sourceApp }),
    deps.usage({ from: windowFrom, to, bucket: 'day', groupBy: 'model', sourceApp }),
    // 注意不传 sourceApp：这是「有哪些应用可选」的全集，不能跟着当前筛选变化
    deps.usage({ from: windowFrom, to, bucket: 'day', groupBy: 'app' }),
    deps.balance(),
    deps.logs({ from: windowFrom, to, sourceApp, limit: 12 })
  ])

  const balance = toCredit(entitlements.availableMicro)
  const monthCost = toCredit(month.costMicro)
  const elapsedDays = daysBetween(startOfMonth(now, timezone), now)
  const dailyAverage = monthCost / elapsedDays
  const monthDaysLeft = dailyAverage > 0 ? Math.floor(balance / dailyAverage) : 0

  const models = byModel.series
    .map((series) => ({
      name: series.label || series.id,
      amount: toCredit(series.points.reduce((sum, point) => sum + point.costMicro, 0))
    }))
    .filter((model) => model.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6)

  const points = trend.series[0]?.points ?? []
  /**
   * 按应用归因：除了总额，还要保留逐日点。
   *
   * 接口 groupBy=app 返回的每个 series 都带 points，与总趋势同一时间轴。
   * 早先只把点求和成 cost，时间维度就丢了——「Claude 这周比上周多吗」答不了。
   * 这里按 points 下标对齐（同一次请求、同一个 bucket，长度天然一致），
   * 万一对不上就以总趋势长度为基准补 0，保证前端叠加时数组等长。
   */
  const sources = byApp.series
    .map((series) => {
      const daily = points.map((_, index) => toCredit(series.points[index]?.costMicro ?? 0))
      return {
        value: series.id || series.label,
        label: series.label || series.id,
        cost: toCredit(series.points.reduce((sum, point) => sum + point.costMicro, 0)),
        series: daily
      }
    })
    .filter((item) => Boolean(item.value))
    .sort((a, b) => b.cost - a.cost)

  const costSeries = points.map((point, index) => ({
    day: index + 1,
    amount: toCredit(point.costMicro)
  }))

  return {
    balance,
    todayCost: toCredit(today.costMicro),
    todayRequests: today.requests,
    todayTokens: today.promptTokens + today.completionTokens,
    monthCost,
    monthRequests: month.requests,
    monthDaysLeft,
    totalCost: toCredit(balanceDetail.consumedMicro),
    updatedAt: entitlements.asOf || to,
    models,
    costSeries,
    costTotal: toCredit(trend.costMicro),
    sources,
    requests: logs.items.map((item) => ({
      id: item.requestId,
      time: item.occurredAt,
      model: item.model,
      input: item.promptTokens,
      output: item.completionTokens,
      cache: item.cachedTokens,
      cost: toCredit(item.costMicro)
    }))
  }
}
