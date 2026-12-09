/**
 * Keycloak 授权码 + PKCE（S256）。
 *
 * 客户端为 realm `consumer` 下的公共客户端 `cpilot`（Client authentication = OFF），
 * 回调地址 `http://127.0.0.1:53100/callback` 已在 Valid redirect URIs 中登记。
 * 因为不带 client_secret，令牌端点只靠 code_verifier 校验，所以 PKCE 不能省。
 */

import { createHash, randomBytes } from 'node:crypto'
import { readIdTokenNonce } from '../auth/claims.ts'

export interface PkcePair {
  verifier: string
  challenge: string
}

export interface AuthorizeParams {
  issuer: string
  clientId: string
  redirectUri: string
  state: string
  nonce: string
  codeChallenge: string
  scope?: string
}

export interface TokenSet {
  accessToken: string
  refreshToken: string
  idToken?: string
  /** 绝对时间戳（毫秒），由 expiresIn 换算 */
  expiresAt: number
  scope?: string
}

interface RawTokenResponse {
  access_token?: string
  refresh_token?: string
  id_token?: string
  expires_in?: number
  scope?: string
  error?: string
  error_description?: string
}

const DEFAULT_SCOPE = 'openid profile email'

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 生成 PKCE 对：verifier 43~128 字符，challenge = BASE64URL(SHA256(verifier)) */
export function createPkcePair(): PkcePair {
  const verifier = base64Url(randomBytes(32))
  const challenge = base64Url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

export function buildAuthorizeUrl(params: AuthorizeParams): string {
  const url = new URL(`${params.issuer.replace(/\/$/, '')}/protocol/openid-connect/auth`)
  url.searchParams.set('client_id', params.clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', params.scope ?? DEFAULT_SCOPE)
  url.searchParams.set('redirect_uri', params.redirectUri)
  url.searchParams.set('state', params.state)
  url.searchParams.set('nonce', params.nonce)
  url.searchParams.set('code_challenge', params.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return url.toString()
}

function tokenEndpoint(issuer: string): string {
  return `${issuer.replace(/\/$/, '')}/protocol/openid-connect/token`
}

async function postToken(
  issuer: string,
  body: Record<string, string>,
  fetchImpl: typeof fetch,
  now: () => number,
  logger?: (line: string) => void
): Promise<TokenSet> {
  const startedAt = Date.now()
  const endpoint = tokenEndpoint(issuer)
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString()
  })

  const raw = (await response.json().catch(() => ({}))) as RawTokenResponse

  /** 只记路径 / 状态 / 错误码；body 里的 code、verifier、refresh_token 永不落日志 */
  logger?.(
    `POST ${new URL(endpoint).pathname} ${response.status} ${Date.now() - startedAt}ms ${
      response.ok && raw.access_token ? 'ok' : (raw.error ?? 'error')
    }`
  )

  if (!response.ok || !raw.access_token) {
    const code = raw.error ?? `http_${response.status}`
    throw new Error(`令牌请求失败：${code}${raw.error_description ? ` - ${raw.error_description}` : ''}`)
  }

  const expiresIn = typeof raw.expires_in === 'number' ? raw.expires_in : 900
  return {
    accessToken: raw.access_token,
    refreshToken: raw.refresh_token ?? '',
    idToken: raw.id_token,
    expiresAt: now() + expiresIn * 1000,
    scope: raw.scope
  }
}

export async function exchangeCode(input: {
  issuer: string
  clientId: string
  redirectUri: string
  code: string
  verifier: string
  fetchImpl?: typeof fetch
  now?: () => number
  logger?: (line: string) => void
}): Promise<TokenSet> {
  return postToken(
    input.issuer,
    {
      grant_type: 'authorization_code',
      client_id: input.clientId,
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.verifier
    },
    input.fetchImpl ?? fetch,
    input.now ?? Date.now,
    input.logger
  )
}

export async function refreshTokenSet(input: {
  issuer: string
  clientId: string
  refreshToken: string
  fetchImpl?: typeof fetch
  now?: () => number
  logger?: (line: string) => void
}): Promise<TokenSet> {
  return postToken(
    input.issuer,
    {
      grant_type: 'refresh_token',
      client_id: input.clientId,
      refresh_token: input.refreshToken
    },
    input.fetchImpl ?? fetch,
    input.now ?? Date.now,
    input.logger
  )
}

/** 提前 60 秒判定过期，避免临界点上打到 401 */
export function isExpiringSoon(tokens: TokenSet, now = Date.now(), skewMs = 60_000): boolean {
  return tokens.expiresAt - skewMs <= now
}

/**
 * 校验 idToken 的 nonce 是否就是本次授权请求发出的那个。
 *
 * 授权码流程里 nonce 是唯一能证明「这份 id_token 是回应我这次请求」的凭据：
 * 缺 id_token、缺声明、值不一致都算失败，不能只校验其中一种。
 */
export function nonceMatches(idToken: string | undefined, expected: string): boolean {
  return readIdTokenNonce(idToken) === expected
}

/** 从回调 URL 里取 code / state / error */
export function parseCallback(rawUrl: string): {
  code?: string
  state?: string
  error?: string
  errorDescription?: string
} {
  const url = new URL(rawUrl)
  return {
    code: url.searchParams.get('code') ?? undefined,
    state: url.searchParams.get('state') ?? undefined,
    error: url.searchParams.get('error') ?? undefined,
    errorDescription: url.searchParams.get('error_description') ?? undefined
  }
}
