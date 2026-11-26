import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError, apiRequest } from './client.ts'

const BASE = 'https://account.example.test'

function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) }
  })
}

test('200 直接返回解析后的 JSON', async () => {
  const data = await apiRequest<{ ok: boolean }>(
    { baseUrl: BASE, fetchImpl: async () => jsonResponse({ ok: true }) },
    '/api/v1/consumer/me'
  )
  assert.deepEqual(data, { ok: true })
})

test('查询参数拼进 URL，空值省略', async () => {
  let seen = ''
  await apiRequest(
    {
      baseUrl: BASE,
      fetchImpl: async (input) => {
        seen = String(input)
        return jsonResponse({})
      }
    },
    '/api/v1/consumer/usage',
    { query: { bucket: 'day', model: undefined, keyId: '' } }
  )

  assert.ok(seen.includes('bucket=day'))
  assert.equal(seen.includes('model='), false)
  assert.equal(seen.includes('keyId='), false)
})

test('带 token 时加 Bearer 头', async () => {
  let auth = ''
  await apiRequest(
    {
      baseUrl: BASE,
      fetchImpl: async (_input, init) => {
        auth = String((init?.headers as Record<string, string>)?.Authorization ?? '')
        return jsonResponse({})
      }
    },
    '/api/v1/consumer/me',
    { token: 'abc' }
  )

  assert.equal(auth, 'Bearer abc')
})

test('业务错误码原样透出，不被 message 影响', async () => {
  await assert.rejects(
    () =>
      apiRequest(
        {
          baseUrl: BASE,
          fetchImpl: async () =>
            jsonResponse(
              { code: 'billing_account_provisioning', message: '权益账户正在开通' },
              { status: 409 }
            )
        },
        '/api/v1/consumer/entitlements'
      ),
    (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.code, 'billing_account_provisioning')
      assert.equal(error.status, 409)
      return true
    }
  )
})

test('429 解析 Retry-After 秒数', async () => {
  await assert.rejects(
    () =>
      apiRequest(
        {
          baseUrl: BASE,
          fetchImpl: async () =>
            jsonResponse(
              { code: 'too_many_requests', message: '操作过于频繁' },
              { status: 429, headers: { 'retry-after': '3' } }
            )
        },
        '/api/v1/consumer/api-key'
      ),
    (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.code, 'too_many_requests')
      assert.equal(error.retryAfterMs, 3000)
      return true
    }
  )
})

test('错误体不是 JSON 时用 HTTP 状态兜底', async () => {
  await assert.rejects(
    () =>
      apiRequest(
        {
          baseUrl: BASE,
          fetchImpl: async () => new Response('<html>502</html>', { status: 502 })
        },
        '/api/v1/public/models'
      ),
    (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 502)
      assert.equal(error.code, 'http_502')
      return true
    }
  )
})

test('网络异常归一为 network_unreachable', async () => {
  await assert.rejects(
    () =>
      apiRequest(
        {
          baseUrl: BASE,
          fetchImpl: async () => {
            throw new Error('getaddrinfo ENOTFOUND')
          }
        },
        '/api/v1/public/models'
      ),
    (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.code, 'network_unreachable')
      return true
    }
  )
})

test('日志只记方法/路径/状态/耗时/错误码，不泄漏 token 与 query', async () => {
  const lines: string[] = []
  await apiRequest(
    {
      baseUrl: BASE,
      fetchImpl: async () => jsonResponse({ ok: true }),
      logger: (line) => lines.push(line)
    },
    '/api/v1/consumer/me',
    { token: 'SECRET_TOKEN', query: { keyId: 'SECRET_VALUE' } }
  )

  assert.equal(lines.length, 1)
  assert.match(lines[0], /^GET \/api\/v1\/consumer\/me 200 \d+ms ok$/)
  assert.ok(!lines[0].includes('SECRET_TOKEN'))
  assert.ok(!lines[0].includes('SECRET_VALUE'))
})

test('失败响应记录服务端错误码', async () => {
  const lines: string[] = []
  await assert.rejects(
    apiRequest(
      {
        baseUrl: BASE,
        fetchImpl: async () => jsonResponse({ code: 'invalid_token' }, { status: 401 }),
        logger: (line) => lines.push(line)
      },
      '/api/v1/consumer/balance',
      { token: 'SECRET_TOKEN' }
    )
  )
  assert.match(lines[0], /^GET \/api\/v1\/consumer\/balance 401 \d+ms invalid_token$/)
  assert.ok(!lines[0].includes('SECRET_TOKEN'))
})
