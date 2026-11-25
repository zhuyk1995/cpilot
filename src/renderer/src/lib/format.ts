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

/** 小额费用：小数位随量级变化，避免 $0.00 吞掉 Haiku 这类明细 */
export function formatUSDFlexible(value: number): string {
  if (value === 0) return '$0.00'
  if (value < 0.01) return `$${value.toFixed(4)}`
  if (value < 1) return `$${value.toFixed(3)}`
  return formatUSD(value)
}