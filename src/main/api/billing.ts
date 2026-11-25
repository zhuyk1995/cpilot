import { apiRequest, type ApiClientOptions } from './client.ts'

export interface Entitlements {
  balanceMicro: number
  giftMicro: number
  purchaseMicro: number
  availableMicro: number
  /** 网关放行口径 = available − 安全边际 */
  budgetMicro: number
  safetyMarginMicro: number
  /** 服务端声明的时间口径，用于「今日 / 本月」边界 */
  timezone: string
  asOf: string
}

export interface BalanceDetail {
  totalMicro: number
  giftMicro: number
  purchaseMicro: number
  grantedMicro: number
  consumedMicro: number
  updatedAt: string
}

type Raw = Record<string, unknown>

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function normalizeEntitlements(raw: unknown): Entitlements {
  const body = (raw ?? {}) as Raw
  return {
    balanceMicro: num(body.balanceMicro),
    giftMicro: num(body.giftMicro),
    purchaseMicro: num(body.purchaseMicro),
    availableMicro: num(body.availableMicro),
    budgetMicro: num(body.budgetMicro),
    safetyMarginMicro: num(body.safetyMarginMicro),
    timezone: str(body.timezone, 'Asia/Shanghai'),
    asOf: str(body.asOf)
  }
}

export function normalizeBalance(raw: unknown): BalanceDetail {
  const body = (raw ?? {}) as Raw
  return {
    totalMicro: num(body.totalMicro),
    giftMicro: num(body.giftMicro),
    purchaseMicro: num(body.purchaseMicro),
    grantedMicro: num(body.grantedMicro),
    consumedMicro: num(body.consumedMicro),
    updatedAt: str(body.updatedAt ?? body.updated_at)
  }
}

export async function fetchEntitlements(
  options: ApiClientOptions,
  token: string
): Promise<Entitlements> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/entitlements', { token })
  return normalizeEntitlements(raw)
}

export async function fetchBalance(
  options: ApiClientOptions,
  token: string
): Promise<BalanceDetail> {
  const raw = await apiRequest<unknown>(options, '/api/v1/consumer/entitlements/balance', { token })
  return normalizeBalance(raw)
}
