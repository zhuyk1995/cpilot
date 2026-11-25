import { apiRequest, type ApiClientOptions } from './client.ts'

export type Bucket = 'hour' | 'day' | 'week' | 'month'
export type GroupBy = 'none' | 'model' | 'app' | 'key'

export interface UsagePoint {
  start: string
  requests: number
  promptTokens: number
  completionTokens: number
  cachedTokens: number
  costMicro: number
}

export interface UsageSeries {
  id: string
  label: string
  points: UsagePoint[]
}

export interface UsageReport {
  from: string
  to: string
  bucket: Bucket
  groupBy: GroupBy
  requests: number
  promptTokens: number
  completionTokens: number
  cachedTokens: number
  costMicro: number
  series: UsageSeries[]
}

export interface UsageLogItem {
  requestId: string
  occurredAt: string
  model: string
  promptTokens: number
  completionTokens: number
  cachedTokens: number
  costMicro: number
  status: string
  sourceApp: string
}

export interface UsageLogPage {
  total: number
  items: UsageLogItem[]
}

export interface UsageQuery {
  from?: string
  to?: string
  bucket?: Bucket
  groupBy?: GroupBy
  sourceApp?: string
  keyId?: string
  model?: string
}

export interface LogsQuery extends UsageQuery {
  status?: 'success' | 'failure'
  limit?: number
  offset?: number
}

type Raw = Record<string, unknown>

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function normalizePoint(raw: unknown): UsagePoint {
  const point = (raw ?? {}) as Raw
  return {
    start: str(point.start),
    requests: num(point.requests),
    promptTokens: num(point.promptTokens),
    completionTokens: num(point.completionTokens),
    cachedTokens: num(point.cachedTokens),
    costMicro: num(point.costMicro)
  }
}

export function normalizeUsage(raw: unknown): UsageReport {
  const body = (raw ?? {}) as Raw
  const series = Array.isArray(body.series) ? body.series : []

  return {
    from: str(body.from),
    to: str(body.to),
    bucket: (str(body.bucket, 'day') as Bucket) ?? 'day',
    groupBy: (str(body.groupBy, 'none') as GroupBy) ?? 'none',
    requests: num(body.requests),
    promptTokens: num(body.promptTokens),
    completionTokens: num(body.completionTokens),
    cachedTokens: num(body.cachedTokens),
    costMicro: num(body.costMicro),
    series: series.map((item) => {
      const entry = (item ?? {}) as Raw
      const points = Array.isArray(entry.points) ? entry.points : []
      return {
        id: str(entry.id),
        label: str(entry.label, str(entry.id)),
        points: points.map(normalizePoint)
      }
    })
  }
}

export function normalizeLogs(raw: unknown): UsageLogPage {
  const body = (raw ?? {}) as Raw
  const items = Array.isArray(body.items) ? body.items : []

  return {
    total: num(body.total),
    items: items.map((item) => {
      const entry = (item ?? {}) as Raw
      return {
        requestId: str(entry.requestId),
        occurredAt: str(entry.occurredAt),
        model: str(entry.model),
        promptTokens: num(entry.promptTokens),
        completionTokens: num(entry.completionTokens),
        cachedTokens: num(entry.cachedTokens),
        costMicro: num(entry.costMicro),
        status: str(entry.status, 'success'),
        sourceApp: str(entry.sourceApp)
      }
    })
  }
}

function toQuery(query: UsageQuery): Record<string, string | undefined> {
  return {
    from: query.from,
    to: query.to,
    bucket: query.bucket,
    groupBy: query.groupBy,
    sourceApp: query.sourceApp,
    keyId: query.keyId,
    model: query.model
  }
}

export async function fetchUsage(
  options: ApiClientOptions,
  token: string,
  query: UsageQuery
): Promise<UsageReport> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/usage', {
    token,
    query: toQuery(query)
  })
  return normalizeUsage(raw)
}

export async function fetchUsageLogs(
  options: ApiClientOptions,
  token: string,
  query: LogsQuery
): Promise<UsageLogPage> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/usage/logs', {
    token,
    query: { ...toQuery(query), status: query.status, limit: query.limit, offset: query.offset }
  })
  return normalizeLogs(raw)
}
