export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export function formatUSD(value: number): string {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

export function formatInt(value: number): string {
  return value.toLocaleString('en-US')
}

/** 积分展示单位：平台统一用积分（1 积分 = ¥1），API 的 *Micro 字段除以 1e6 */
export const CREDIT_UNIT = '积分'

/** micro → 积分数值 */
export function microToCredit(micro: number): number {
  return micro / 1_000_000
}

/** 积分格式化：千分位 + 最多两位小数，不带货币符号 */
export function formatCredits(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2
  })
}

/** 小额费用：小数位随量级变化，避免 $0.00 吞掉 Haiku 这类明细 */
export function formatUSDFlexible(value: number): string {
  if (value === 0) return '$0.00'
  if (value < 0.01) return `$${value.toFixed(4)}`
  if (value < 1) return `$${value.toFixed(3)}`
  return formatUSD(value)
}