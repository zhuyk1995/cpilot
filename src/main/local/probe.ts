import type { ModelListResult, ModelOption, ProbeResult } from '../../shared/local'
import { errorText } from '../../shared/errors.ts'

/**
 * 网关探测：一次 GET {baseUrl}/v1/models，同时服务「测试连接」与「获取模型列表」。
 * 不消耗额度；超时 8 秒，慢网关也不至于把界面吊死。
 */
interface GatewayReply {
  ok: boolean
  status?: number
  code: NonNullable<ProbeResult['code']>
  message: string
  latencyMs: number
  models: ModelOption[]
  /** 实际打出去的地址：排障时最需要的一行信息 */
  target?: string
}

function normalizeModels(body: unknown): ModelOption[] {
  const list =
    (body as { data?: unknown[] })?.data ?? (body as { models?: unknown[] })?.models ?? []
  if (!Array.isArray(list)) return []

  const seen = new Set<string>()
  const options: ModelOption[] = []

  for (const item of list) {
    const raw =
      typeof item === 'string' ? { id: item } : (item as { id?: string; owned_by?: string })
    const id = typeof raw?.id === 'string' ? raw.id.trim() : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    options.push({ id, ownedBy: typeof raw.owned_by === 'string' ? raw.owned_by : undefined })
  }

  return options.sort((a, b) => a.id.localeCompare(b.id))
}

async function callModels(input: {
  baseUrl: string
  token: string
  timeoutMs?: number
}): Promise<GatewayReply> {
  const startedAt = Date.now()
  const baseUrl = input.baseUrl.trim().replace(/\/+$/, '')

  if (!baseUrl) {
    return { ok: false, code: 'invalid_url', message: errorText('invalid_url'), latencyMs: 0, models: [] }
  }

  let url: URL
  try {
    url = new URL(`${baseUrl}/v1/models`)
  } catch {
    return {
      ok: false,
      code: 'invalid_url',
      message: errorText('invalid_url'),
      latencyMs: 0,
      models: []
    }
  }

  const target = `${url.host}${url.pathname}`
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${input.token.trim()}`,
        accept: 'application/json'
      },
      signal: AbortSignal.timeout(input.timeoutMs ?? 8000)
    })

    const latencyMs = Date.now() - startedAt
    const status = response.status

    if (status === 200) {
      let models: ModelOption[] = []
      try {
        models = normalizeModels(await response.json())
      } catch {
        models = []
      }
      return { ok: true, status, code: 'ok', message: '连接正常', latencyMs, models, target }
    }

    if (status === 401 || status === 403) {
      return {
        ok: false,
        status,
        code: 'auth_failed',
        // 别只说「重新登录」：如果密钥来自平台、地址却是别的网关，重登多少次都是同一把
        message: errorText('auth_failed'),
        latencyMs,
        models: [],
        target
      }
    }
    if (status === 402) {
      return {
        ok: false,
        status,
        code: 'payment_required',
        message: errorText('payment_required'),
        latencyMs,
        models: [],
        target
      }
    }
    if (status === 429) {
      return {
        ok: false,
        status,
        code: 'rate_limited',
        message: errorText('rate_limited'),
        latencyMs,
        models: [],
        target
      }
    }
    if (status === 404) {
      return {
        ok: false,
        status,
        code: 'not_found',
        message: errorText('not_found'),
        latencyMs,
        models: [],
        target
      }
    }

    return {
      ok: false,
      status,
      code: 'server_error',
      message: errorText('server_error'),
      latencyMs,
      models: [],
      target
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const name = error instanceof Error ? error.name : ''
    if (name === 'TimeoutError' || name === 'AbortError') {
      return {
        ok: false,
        code: 'timeout',
        message: errorText('timeout'),
        latencyMs,
        models: []
      }
    }
    return {
      ok: false,
      code: 'network',
      message: errorText('network'),
      latencyMs,
      models: []
    }
  }
}

/** 探活：状态分类 + 时延 + 模型数量 */
export async function probeGateway(input: {
  baseUrl: string
  token: string
  timeoutMs?: number
}): Promise<ProbeResult> {
  const reply = await callModels(input)
  return {
    ok: reply.ok,
    status: reply.status,
    code: reply.code,
    message: reply.message,
    latencyMs: reply.latencyMs,
    modelCount: reply.ok ? reply.models.length : undefined,
    target: reply.target
  }
}

/** 模型目录：供接入表单的「获取模型列表」使用 */
export async function fetchModels(input: {
  baseUrl: string
  token: string
  timeoutMs?: number
}): Promise<ModelListResult> {
  const reply = await callModels(input)
  return {
    ok: reply.ok,
    code: reply.code,
    message: reply.message,
    latencyMs: reply.latencyMs,
    models: reply.models,
    target: reply.target
  }
}
