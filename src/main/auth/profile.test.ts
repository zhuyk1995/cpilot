import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveProfile } from './profile.ts'

function token(payload: unknown): string {
  return `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`
}

const options = {
  baseUrl: 'https://account.example.test',
  fetchImpl: async () => new Response('{"name":"API用户","email":"api@b.test","plan":"PRO"}', { status: 200 })
}

test('接口优先', async () => {
  const result = await resolveProfile(
    { token: 't', idToken: token({ email: 'id@b.test', name: 'ID用户' }) },
    options
  )
  assert.equal(result.source, 'api')
  assert.equal(result.profile.name, 'API用户')
  assert.equal(result.profile.plan, 'PRO')
})

test('接口失败回退 idToken，且不带 plan', async () => {
  const result = await resolveProfile(
    {
      token: 't',
      idToken: token({ email: 'id@b.test', name: 'ID用户' })
    },
    {
      baseUrl: 'https://account.example.test',
      fetchImpl: async () => new Response('{"code":"invalid_token"}', { status: 401 })
    }
  )
  assert.equal(result.source, 'idToken')
  assert.equal(result.profile.email, 'id@b.test')
  assert.equal(result.profile.plan, undefined)
  assert.equal(result.code, 'invalid_token')
})

test('两条路都空时返回空 profile，不回退 mock', async () => {
  const result = await resolveProfile({}, options)
  assert.equal(result.source, undefined)
  assert.deepEqual(result.profile, {})
})
