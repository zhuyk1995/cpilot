/**
 * 平台主 Key：登录后自动签发并写入本机 vault，供「应用生效」写入各 agent 配置。
 *
 * 接口（见 docs/08-api-mapping.md §3）：
 *   GET  /api/v1/consumer/api-key          → 元数据（hint 后 4 位）
 *   POST /api/v1/consumer/api-key/reveal   → 明文 key，首次调用自动生成
 *   POST /api/v1/consumer/api-key/rotate   → 轮换，旧 Key 立即失效
 *
 * 服务端字段命名可能与文档有出入，这里做宽松归一化；拿不到就返回 undefined，
 * 绝不编造密钥，也不把完整 key 写进日志。
 */
import { apiRequest, type ApiClientOptions } from './client.ts'

function str(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

export interface ApiKeyInfo {
  exists?: boolean
  hint?: string
  keyId?: string
}

/** 兼容顶层与 data 包裹两种响应形态 */
function unwrap(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {}
  const body = raw as Record<string, unknown>
  return body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : body
}

export function normalizeApiKeyMeta(raw: unknown): ApiKeyInfo {
  const body = unwrap(raw)
  const exists = body.exists
  return {
    exists: typeof exists === 'boolean' ? exists : undefined,
    hint: str(body.hint) ?? str(body.keyHint) ?? str(body.key_tail),
    keyId: str(body.keyId) ?? str(body.key_id)
  }
}

export async function fetchApiKeyMeta(
  options: ApiClientOptions,
  token: string
): Promise<ApiKeyInfo> {
  return normalizeApiKeyMeta(
    await apiRequest<unknown>(options, '/api/v1/consumer/api-key', { token })
  )
}

/** 取明文 key 时命中的字段名，用于确认服务端真实字段（只记名字，不记值） */
export type ApiKeyField = 'key' | 'apiKey' | 'api_key' | 'secret'

export interface RevealResult {
  key?: string
  /** 命中的字段名；没取到时为空 */
  field?: ApiKeyField
  /** 响应里出现过的顶层键名：取不到密钥时靠它定位真实字段，绝不打印值 */
  seen: string[]
}

const FIELDS: ApiKeyField[] = ['key', 'apiKey', 'api_key', 'secret']

/**
 * 取明文 key；同时回报「是哪个字段给的」。
 * 兼容 key / apiKey / api_key / secret 与 data 包裹；都没命中就返回空，绝不编造。
 */
export async function revealApiKey(
  options: ApiClientOptions,
  token: string
): Promise<RevealResult> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/api-key/reveal', {
    token,
    method: 'POST',
    body: {}
  })
  const body = unwrap(raw)
  const seen = Object.keys(body)

  for (const field of FIELDS) {
    const value = str(body[field])
    if (value) return { key: value, field, seen }
  }
  return { seen }
}

export interface RotateResult {
  /**
   * 轮换后的新 Key 明文。
   *
   * rotate 的响应形态有两种可能，文档没写清：
   *   A. 直接返回新明文（和 reveal 同形）→ 这里就有值
   *   B. 只返回 hint / 元数据 → 这里为空，调用方必须再调一次 reveal 取明文
   * 两种都要能走通，所以不在这里猜，由调用方按 key 是否存在决定下一步。
   */
  key?: string
  /** 命中的字段名；没拿到明文时为空 */
  field?: ApiKeyField
  /** 响应里出现过的顶层键名，用于确认服务端真实字段（不记值） */
  seen: string[]
  /** 响应里带的 hint（后 4 位）；有些实现只给这个 */
  hint?: string
}

/**
 * 轮换主 Key：旧 Key 立即失效。
 *
 * 危险操作，调用方必须先做二次确认。这里只负责发请求与解析，
 * 「写 vault / 重写应用配置」的顺序由上层编排——顺序错了会让用户彻底断掉。
 */
export async function rotateApiKey(
  options: ApiClientOptions,
  token: string
): Promise<RotateResult> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/api-key/rotate', {
    token,
    method: 'POST',
    body: {}
  })
  const body = unwrap(raw)
  const seen = Object.keys(body)
  const hint = str(body.hint) ?? str(body.keyHint) ?? str(body.key_tail)

  for (const field of FIELDS) {
    const value = str(body[field])
    if (value) return { key: value, field, seen, ...(hint ? { hint } : {}) }
  }
  return { seen, ...(hint ? { hint } : {}) }
}
