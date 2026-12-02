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
  /** 平台账户中心地址，由主进程注入，界面不展示 */
  baseUrl: string
  /** 测试注入用 */
  fetchImpl?: typeof fetch
  timeoutMs?: number
  /** 请求日志钩子：只传方法、路径、状态、耗时、错误码，不含 query / header / body */
  logger?: (line: string) => void
}

export interface RequestOptions {
  query?: Record<string, string | number | undefined>
  /** Bearer 令牌；匿名接口不传 */
  token?: string
  signal?: AbortSignal
  /** 默认 GET；reveal / rotate 这类写操作用 POST */
  method?: 'GET' | 'POST'
  body?: Record<string, unknown>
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
  const startedAt = Date.now()
  /** 只记路径，不记 query（可能含 token / 用户标识） */
  const safePath = new URL(url).pathname
  const method = requestOptions.method ?? 'GET'
  const emit = (status: number, result: string): void => {
    options.logger?.(`${method} ${safePath} ${status} ${Date.now() - startedAt}ms ${result}`)
  }

  let response: Response
  try {
    response = await doFetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(requestOptions.body ? { 'Content-Type': 'application/json' } : {}),
        ...(requestOptions.token ? { Authorization: `Bearer ${requestOptions.token}` } : {})
      },
      body: requestOptions.body ? JSON.stringify(requestOptions.body) : undefined,
      signal: requestOptions.signal ?? AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    emit(0, 'network_unreachable')
    const reason = error instanceof Error ? error.message : String(error)
    throw new ApiError({ code: 'network_unreachable', status: 0, message: reason })
  }

  if (response.ok) {
    emit(response.status, 'ok')
    return (await response.json()) as T
  }

  let body: ErrorBody = {}
  try {
    body = (await response.json()) as ErrorBody
  } catch {
    // 非 JSON 错误体（网关 502 HTML 之类），保持兜底
  }

  const code = body.code ?? fallbackCode(response.status, body.error)
  emit(response.status, code)
  const retryAfterMs =
    response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined

  throw new ApiError({
    code,
    status: response.status,
    message: body.message ?? '请求暂时失败，请稍后重试',
    retryAfterMs
  })
}
