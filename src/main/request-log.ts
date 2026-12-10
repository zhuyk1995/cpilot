/**
 * 请求明细分页的纯逻辑：把接口返回映射成界面用的结构，并算「还有没有下一页」。
 *
 * 抽成纯函数是因为「hasMore 怎么算」最容易出错：
 * 接口给 total，但某些实现只给本页条数；两种都要能得出正确结论，
 * 而且不能被 offset 的边界（刚好取满最后一页）骗到。
 */

import type { UsageLogItem, UsageLogPage, UsageReport } from '../main/api/usage.ts'
import type {
  RequestLogItem,
  RequestLogModelOption,
  RequestLogPage,
  RequestLogQuery
} from '../shared/requests.ts'

export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 200
/** 接口窗口上限 400 天（见 docs/08） */
export const MAX_DAYS = 400

export function normalizeQuery(query: RequestLogQuery = {}): {
  limit: number
  offset: number
  days: number
  sourceApp?: string
  model?: string
  status?: 'success' | 'failure'
} {
  const clamp = (value: number | undefined, min: number, max: number, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
    return Math.min(Math.max(Math.floor(value), min), max)
  }
  return {
    limit: clamp(query.limit, 1, MAX_LIMIT, DEFAULT_LIMIT),
    offset: clamp(query.offset, 0, Number.MAX_SAFE_INTEGER, 0),
    days: clamp(query.days, 1, MAX_DAYS, 30),
    ...(query.sourceApp ? { sourceApp: query.sourceApp } : {}),
    ...(query.model ? { model: query.model } : {}),
    ...(query.status ? { status: query.status } : {})
  }
}

export function toCredit(micro: number): number {
  if (!Number.isFinite(micro)) return 0
  return Math.round(micro) / 1_000_000
}

/**
 * 模型筛选项：从 `usage?groupBy=model` 的 series 里取。
 *
 * 为什么不用 `/public/models` 目录（77 个 id）：目录里绝大多数模型这个账号从没调用过，
 * 列出来选了也是空表。这里只保留窗口内真有请求的，按消耗降序——
 * 与概览「模型消耗分布」同一口径，用户看到的第一项就是他花钱最多的那个。
 *
 * 窗口内消耗为 0 的模型也保留：qwen3-vl-plus 这类可能只跑了几次，
 * 按消耗过滤会让「我明明调过」变成筛不到。
 */
export function buildModelOptions(report: UsageReport): RequestLogModelOption[] {
  return report.series
    .map((series) => ({
      id: series.id || series.label,
      cost: toCredit(series.points.reduce((sum, point) => sum + point.costMicro, 0)),
      requests: series.points.reduce((sum, point) => sum + point.requests, 0)
    }))
    .filter((option) => Boolean(option.id))
    .sort((a, b) => b.cost - a.cost || b.requests - a.requests)
}

export function mapLogItem(item: UsageLogItem): RequestLogItem {
  return {
    id: item.requestId,
    time: item.occurredAt,
    model: item.model,
    input: item.promptTokens,
    output: item.completionTokens,
    cache: item.cachedTokens,
    cost: toCredit(item.costMicro),
    status: item.status || 'success',
    sourceApp: item.sourceApp || ''
  }
}

/**
 * 组装分页结果。
 *
 * hasMore 判定优先用 total（最准）；total 缺失或为 0 时退回「本页是否取满」——
 * 取满说明可能还有，宁可让用户多点一次「加载更多」，也不要提前说「到底了」。
 */
export function buildLogPage(
  page: UsageLogPage,
  options: { offset: number; limit: number }
): RequestLogPage {
  const items = page.items.map(mapLogItem)
  const loaded = options.offset + items.length
  const hasMore = page.total > 0 ? loaded < page.total : items.length >= options.limit
  return {
    ok: true,
    total: page.total > 0 ? page.total : loaded,
    items,
    hasMore
  }
}

/** 失败结果：界面按 code 取统一文案 */
export function failedLogPage(code: string): RequestLogPage {
  return { ok: false, code, total: 0, items: [], hasMore: false }
}
