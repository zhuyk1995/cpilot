/**
 * 平台主 Key：登录后自动签发并写入本机 vault，供「应用生效」写入各 agent 配置。
 *
 * 接口（见 docs/08-api-mapping.md §3）：
 *   GET  /api/v1/consumer/api-key          → 元数据（hint 后 4 位）
 *   POST /api/v1/consumer/api-key/reveal   → 明文 key，首次调用自动生成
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

/** 取明文 key；响应里 key / apiKey / secret 任一命中即可 */
export async function revealApiKey(options: ApiClientOptions, token: string): Promise<string | undefined> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/api-key/reveal', {
    token,
    method: 'POST',
    body: {}
  })
  const body = unwrap(raw)
  return str(body.key) ?? str(body.apiKey) ?? str(body.api_key) ?? str(body.secret)
}
