import type { UserProfile } from '../../shared/profile'
import { apiRequest, type ApiClientOptions } from './client.ts'

function str(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

/**
 * 后端字段命名未最终确认，做宽松归一化。
 * 支持顶层与 `data` 包裹两种形态，缺的字段留 undefined，绝不编造。
 */
export function normalizeProfile(raw: unknown): UserProfile {
  if (!raw || typeof raw !== 'object') return {}
  const body = raw as Record<string, unknown>
  const wrapped = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {}
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = str(body[key]) ?? str(wrapped[key])
      if (value) return value
    }
    return undefined
  }

  return {
    name: pick('name', 'nickname', 'displayName', 'preferred_username'),
    // 注意：这里不再用 phone 兜底 email。混在一起会让界面把手机号当邮箱显示，
    // 标签写着「邮箱」值却是 `+8618317004274`，用户一看就觉得怪。
    email: pick('email', 'mail'),
    phone: pick('phone', 'mobile', 'phoneNumber', 'phone_number'),
    plan: pick('plan', 'subscription', 'tier')
  }
}

/** 用户信息接口；失败由 apiRequest 抛 ApiError，交给上层回退 idToken */
export async function fetchMe(options: ApiClientOptions, token: string): Promise<UserProfile> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/me', { token })
  return normalizeProfile(raw)
}
