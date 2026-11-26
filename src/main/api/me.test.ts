import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from './client.ts'
import { fetchMe, normalizeProfile } from './me.ts'

test('归一化顶层字段', () => {
  assert.deepEqual(normalizeProfile({ name: '李坤', email: 'a@b.test', plan: 'PRO' }), {
    name: '李坤',
    email: 'a@b.test',
    plan: 'PRO'
  })
})

test('归一化 data 包裹与字段别名', () => {
  const profile = normalizeProfile({
    data: { nickname: 'nick', phone: '13800000000', subscription: 'BASIC' }
  })
  assert.deepEqual(profile, { name: 'nick', email: '13800000000', plan: 'BASIC' })
})

test('字段缺失留空，不编造', () => {
  assert.deepEqual(normalizeProfile({ name: '' }), { name: undefined, email: undefined, plan: undefined })
  assert.deepEqual(normalizeProfile(null), {})
})

test('401 抛 ApiError', async () => {
  await assert.rejects(
    fetchMe(
      {
        baseUrl: 'https://account.example.test',
        fetchImpl: async () => new Response('{"code":"invalid_token"}', { status: 401 })
      },
      'token'
    ),
    (error: unknown) => error instanceof ApiError && error.code === 'invalid_token'
  )
})
