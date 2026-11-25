import { displayModelName, type ModelCatalog, type ModelInfo } from '../../shared/api.ts'
import { apiRequest, type ApiClientOptions } from './client.ts'

export type { ModelCatalog, ModelInfo }
export { displayModelName }

interface RawModel {
  id?: unknown
  family?: unknown
  owned_by?: unknown
  protocol?: unknown
  mode?: unknown
  discount_ratio?: unknown
}

interface RawCatalog {
  updatedAt?: unknown
  updated_at?: unknown
  currency?: unknown
  creditsPerUsd?: unknown
  credits_per_usd?: unknown
  models?: unknown
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 把接口响应收敛成内部结构；未知字段忽略，缺失字段给安全默认值 */
export function normalizeCatalog(raw: unknown): ModelCatalog {
  const body = (raw ?? {}) as RawCatalog
  const list = Array.isArray(body.models) ? body.models : []

  const models = list
    .map((item) => {
      const model = (item ?? {}) as RawModel
      const id = asString(model.id)
      if (!id) return null
      return {
        id,
        family: asString(model.family, id),
        ownedBy: asString(model.owned_by, 'unknown'),
        protocol: asString(model.protocol, ''),
        mode: asString(model.mode, 'chat'),
        discountRatio: asNumber(model.discount_ratio)
      } satisfies ModelInfo
    })
    .filter((model): model is ModelInfo => model !== null)

  return {
    updatedAt: asString(body.updatedAt ?? body.updated_at),
    currency: asString(body.currency, 'USD'),
    creditsPerUsd: asNumber(body.creditsPerUsd ?? body.credits_per_usd) ?? 7.2,
    models
  }
}

export function createModelCatalogClient(options: ApiClientOptions): {
  fetchCatalog: () => Promise<ModelCatalog>
} {
  let cache: { catalog: ModelCatalog; expiresAt: number } | null = null

  return {
    async fetchCatalog(): Promise<ModelCatalog> {
      const now = Date.now()
      if (cache && cache.expiresAt > now) return cache.catalog

      const raw = await apiRequest<unknown>(options, '/api/v1/public/models')
      const catalog = normalizeCatalog(raw)
      // 服务端 5 秒缓存，本地放宽到 60 秒，避免切页面时反复打接口
      cache = { catalog, expiresAt: now + 60_000 }
      return catalog
    }
  }
}
