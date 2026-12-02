import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeApiKeyMeta, revealApiKey } from './api-key.ts'

const options = (body: unknown, status = 200) => ({
  baseUrl: 'https://account.example',
  fetchImpl: (async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })) as unknown as typeof fetch
})

test('api-key 元数据：顶层与 data 包裹都能解析', () => {
  assert.deepEqual(normalizeApiKeyMeta({ exists: true, hint: 'ab12', keyId: 'k-1' }), {
    exists: true,
    hint: 'ab12',
    keyId: 'k-1'
  })
  assert.deepEqual(normalizeApiKeyMeta({ data: { exists: true, key_tail: '9xyz' } }), {
    exists: true,
    hint: '9xyz',
    keyId: undefined
  })
})

test('拿不到字段时不编造密钥', () => {
  assert.deepEqual(normalizeApiKeyMeta({}), { exists: undefined, hint: undefined, keyId: undefined })
})

test('reveal 走 POST，并从常见字段名取明文', async () => {
  let method = ''
  let token = ''
  let requestBody = ''
  const client = {
    baseUrl: 'https://account.example',
    fetchImpl: (async (url: string, init: RequestInit) => {
      method = init.method ?? ''
      token = String((init.headers as Record<string, string>)?.Authorization ?? '')
      requestBody = String(init.body ?? '')
      return new Response(JSON.stringify({ data: { key: 'sk-real-key' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }) as unknown as typeof fetch
  }

  const result = await revealApiKey(client, 'tok-1')
  assert.equal(result.key, 'sk-real-key')
  assert.equal(result.field, 'key')
  assert.equal(method, 'POST')
  assert.equal(token, 'Bearer tok-1')
  assert.equal(requestBody, '{}')
})

test('reveal 兼容 api_key / secret 字段，并回报命中的字段名', async () => {
  const a = await revealApiKey(options({ api_key: 'sk-a' }), 't')
  assert.equal(a.key, 'sk-a')
  assert.equal(a.field, 'api_key')

  const b = await revealApiKey(options({ secret: 'sk-b' }), 't')
  assert.equal(b.key, 'sk-b')
  assert.equal(b.field, 'secret')
})

test('reveal 取不到时返回空并列出响应键名，便于定位真实字段', async () => {
  const result = await revealApiKey(options({ data: { plaintext: 'sk-x', hint: 'abcd' } }), 't')
  assert.equal(result.key, undefined)
  assert.equal(result.field, undefined)
  assert.deepEqual(result.seen, ['plaintext', 'hint'])
})
