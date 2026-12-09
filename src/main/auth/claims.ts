/**
 * 只解码 idToken 的 payload：展示用 claims，外加 nonce 供调用方校验。
 * token 来自 HTTPS token 端点且加密落盘；这里不做任何授权判断，nonce 比对在调用侧。
 */
export interface IdTokenClaims {
  email?: string
  phone?: string
  name?: string
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

function decodePayload(part: string): Record<string, unknown> | undefined {
  try {
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

function payloadOf(idToken?: string): Record<string, unknown> | undefined {
  if (!idToken) return undefined
  const parts = idToken.split('.')
  if (parts.length < 2) return undefined
  return decodePayload(parts[1])
}

export function decodeIdTokenClaims(idToken?: string): IdTokenClaims {
  const payload = payloadOf(idToken)
  if (!payload) return {}

  return {
    email: text(payload.email) ?? text(payload.upn),
    phone: text(payload.phone_number) ?? text(payload.phone),
    name: text(payload.name) ?? text(payload.nickname) ?? text(payload.preferred_username)
  }
}

/** idToken 里的 nonce 声明；没有 idToken / 没有该声明都返回 undefined */
export function readIdTokenNonce(idToken?: string): string | undefined {
  return text(payloadOf(idToken)?.['nonce'])
}
