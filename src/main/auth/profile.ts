import type { ApiClientOptions, ApiError } from '../api/client.ts'
import { fetchMe } from '../api/me.ts'
import type { ProfileResult, UserProfile } from '../../shared/profile'
import { decodeIdTokenClaims } from './claims.ts'

export interface ProfileInput {
  /** 已确认可用的 access token；未登录时为空 */
  token?: string
  /** idToken，仅用于 API 失败时回退展示信息 */
  idToken?: string
}

function hasAny(profile: UserProfile): boolean {
  return Boolean(profile.email || profile.phone || profile.name || profile.plan)
}

/**
 * 优先平台接口，失败或字段全空时回退 idToken claims。
 * 两条路都没有就返回空 profile，让 UI 隐藏字段——不回退 mock。
 */
export async function resolveProfile(
  input: ProfileInput,
  options: ApiClientOptions
): Promise<ProfileResult> {
  const claims = decodeIdTokenClaims(input.idToken)

  if (!input.token) {
    return hasAny(claims)
      ? { ok: true, profile: claims, source: 'idToken', code: 'unauthenticated' }
      : { ok: true, profile: {}, code: 'unauthenticated' }
  }

  try {
    const profile = await fetchMe(options, input.token)
    if (hasAny(profile)) return { ok: true, profile, source: 'api' }
    return hasAny(claims)
      ? { ok: true, profile: claims, source: 'idToken', code: 'profile_empty' }
      : { ok: true, profile: {}, code: 'profile_empty' }
  } catch (error) {
    const code = (error as ApiError).code ?? 'profile_unavailable'
    return hasAny(claims)
      ? { ok: true, profile: claims, source: 'idToken', code }
      : { ok: true, profile: {}, code }
  }
}
