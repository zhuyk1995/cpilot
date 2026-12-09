import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import {
  buildAuthorizeUrl,
  createPkcePair,
  exchangeCode,
  isExpiringSoon,
  nonceMatches,
  parseCallback,
  refreshTokenSet
} from './auth.ts'

const ISSUER = 'https://sso.example.test/realms/consumer'

function base64Url(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

test('PKCE challenge 等于 verifier 的 SHA256 base64url', () => {
  const { verifier, challenge } = createPkcePair()
  const expected = base64Url(createHash('sha256').update(verifier).digest())

  assert.equal(challenge, expected)
  assert.ok(verifier.length >= 43 && verifier.length <= 128)
  assert.equal(/[+/=]/.test(challenge), false)
})

test('授权 URL 带齐 PKCE 与 state/nonce', () => {
  const url = new URL(
    buildAuthorizeUrl({
      issuer: ISSUER,
      clientId: 'fast-sso-consumer',
      redirectUri: 'http://127.0.0.1:53100/callback',
      state: 'st-1',
      nonce: 'no-1',
      codeChallenge: 'ch-1'
    })
  )

  assert.equal(url.origin + url.pathname, `${ISSUER}/protocol/openid-connect/auth`)
  assert.equal(url.searchParams.get('client_id'), 'fast-sso-consumer')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('code_challenge'), 'ch-1')
  assert.equal(url.searchParams.get('state'), 'st-1')
  assert.equal(url.searchParams.get('nonce'), 'no-1')
  assert.equal(url.searchParams.get('scope'), 'openid profile email')
})

test('授权码换令牌：解析 expiresIn 为绝对时间', async () => {
  const tokens = await exchangeCode({
    issuer: ISSUER,
    clientId: 'fast-sso-consumer',
    redirectUri: 'http://127.0.0.1:53100/callback',
    code: 'c1',
    verifier: 'v1',
    now: () => 1_000_000,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          access_token: 'at',
          refresh_token: 'rt',
          id_token: 'idt',
          expires_in: 900,
          scope: 'openid'
        }),
        { status: 200 }
      )
  })

  assert.equal(tokens.accessToken, 'at')
  assert.equal(tokens.refreshToken, 'rt')
  assert.equal(tokens.expiresAt, 1_000_000 + 900_000)
})

test('换令牌失败时带出 Keycloak 的 error', async () => {
  await assert.rejects(
    () =>
      exchangeCode({
        issuer: ISSUER,
        clientId: 'c',
        redirectUri: 'r',
        code: 'bad',
        verifier: 'v',
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Code expired' }), {
            status: 400
          })
      }),
    /invalid_grant/
  )
})

test('刷新令牌同样走 token 端点', async () => {
  let body = ''
  const tokens = await refreshTokenSet({
    issuer: ISSUER,
    clientId: 'c',
    refreshToken: 'old-rt',
    now: () => 0,
    fetchImpl: async (_input, init) => {
      body = String(init?.body ?? '')
      return new Response(JSON.stringify({ access_token: 'new-at', refresh_token: 'new-rt', expires_in: 900 }), {
        status: 200
      })
    }
  })

  assert.ok(body.includes('grant_type=refresh_token'))
  assert.ok(body.includes('refresh_token=old-rt'))
  assert.equal(tokens.accessToken, 'new-at')
})

test('过期判定带 60 秒提前量', () => {
  const tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 120_000 }

  assert.equal(isExpiringSoon(tokens, 100_000), true) // 剩 20 秒
  assert.equal(isExpiringSoon(tokens, 10_000), false)
})

test('解析回调 URL 的 code / state / error', () => {
  const ok = parseCallback('http://127.0.0.1:53100/callback?code=abc&state=xyz')
  assert.equal(ok.code, 'abc')
  assert.equal(ok.state, 'xyz')

  const failed = parseCallback(
    'http://127.0.0.1:53100/callback?error=access_denied&error_description=user%20cancelled'
  )
  assert.equal(failed.error, 'access_denied')
  assert.equal(failed.errorDescription, 'user cancelled')
})

function idToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `header.${body}.signature`
}

test('nonce 校验：只认本次请求发出的那个值', () => {
  assert.equal(nonceMatches(idToken({ nonce: 'no-1' }), 'no-1'), true)
  // 值不同 = 这份 id_token 不是回应本次请求
  assert.equal(nonceMatches(idToken({ nonce: 'no-2' }), 'no-1'), false)
  // 没有 id_token、没有 nonce 声明都不能算通过
  assert.equal(nonceMatches(undefined, 'no-1'), false)
  assert.equal(nonceMatches(idToken({ email: 'a@b.test' }), 'no-1'), false)
})
