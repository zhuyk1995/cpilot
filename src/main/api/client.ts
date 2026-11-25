/**
 * 平台 API 客户端底座。
 *
 * 约定（见 api-reference §0.5）：
 *   - 错误一律按 `code` 分支，`message` 只用于展示（服务端会改词）
 *   - 429 带 Retry-After，调用方据此退避，不要盲目重试
 *   - 所有时间字段是 ISO-8601 Instant，展示时按 Asia/Shanghai 渲染
 */

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  /** 429 时的建议等待时间（毫秒） */
  readonly retryAfterMs?: number

  constructor(input: { code: string; status: number; message: string; retryAfterMs?: number }) {
    super(input.message)
    this.name = 'ApiError'
    this.code = input.code
    this.status = input.status
    this.retryAfterMs = input.retryAfterMs
  }
}

export interface ApiClientOptions {
  /** 例如 https://account.callfansai.com */
  baseUrl: string
  /** 测试注入用 */
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export interface RequestOptions {
  query?: Record<string, string | number | undefined>
  /** Bearer 令牌；匿名接口不传 */
  token?: string
  signal?: AbortSignal
}

interface ErrorBody {
  code?: string
  message?: string
  /** 部分网关错误只给 HTTP 状态名 */
  error?: string
}

function buildUrl(baseUrl: string, path: string, query?: RequestOptions['query']): string {
  const url = new URL(path, baseUrl)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === '') continue
    url.searchParams.set(key, String(value))
  }
  return url.toString()
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(header)
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now())
}

/** 4xx/5xx 兜底码：HTTP 状态名的下划线形式 */
function fallbackCode(status: number, error?: string): string {
  const source = error || ''
  return source ? source.toLowerCase().replace(/\s+/g, '_') : `http_${status}`
}

export async function apiRequest<T>(
  options: ApiClientOptions,
  path: string,
  requestOptions: RequestOptions = {}
): Promise<T> {
  const doFetch = options.fetchImpl ?? fetch
  const url = buildUrl(options.baseUrl, path, requestOptions.query)
  const timeoutMs = options.timeoutMs ?? 15_000

  let response: Response
  try {
    response = await doFetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(requestOptions.token ? { Authorization: `Bearer ${requestOptions.token}` } : {})
      },
      signal: requestOptions.signal ?? AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new ApiError({ code: 'network_unreachable', status: 0, message: reason })
  }

  if (response.ok) {
    return (await response.json()) as T
  }

  let body: ErrorBody = {}
  try {
    body = (await response.json()) as ErrorBody
  } catch {
    // 非 JSON 错误体（网关 502 HTML 之类），保持兜底
  }

  const code = body.code ?? fallbackCode(response.status, body.error)
  const retryAfterMs =
    response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined

  throw new ApiError({
    code,
    status: response.status,
    message: body.message ?? `请求失败（HTTP ${response.status}）`,
    retryAfterMs
  })
}
