import { twMerge } from 'tailwind-merge'

/**
 * 类名合并：同一属性的后者覆盖前者（h-8 覆盖 h-9、px-2 覆盖 px-5）。
 *
 * 以前是纯字符串拼接，调用方想改高度只能在注释里写「这里直接写死尺寸」，
 * 于是全站出现了十几套按钮尺寸。改成 twMerge 之后，组件默认值与局部覆盖
 * 能按预期生效，组件库才有办法收口。
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return twMerge(parts.filter(Boolean).join(' '))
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
/** Token 数量按中文习惯换算：亿 / 万 */
export function formatTokenCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)} 亿`
  if (value >= 1e4) return `${(value / 1e4).toFixed(0)} 万`
  return formatInt(Math.round(value))
}

/** ISO 时间 → 本地 HH:mm:ss（列表用） */
export function formatClock(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

/** ISO 时间 → 本地 MM-DD HH:mm */
export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

/** 字节数 → 人类可读（1024 进制，保留一位小数） */
export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${size >= 100 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`
}

/** 传输速度 */
export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—'
  return `${formatBytes(bytesPerSecond)}/s`
}

/**
 * 剩余时间：只在「能算出个大概」时给，否则返回空串。
 * 实现放在 shared/eta.ts（可单测），这里只做转出，调用方仍从 lib/format 引。
 */
export { formatEta } from '@shared/eta'

// 账号展示工具放在 shared，能进单测；这里转出去，调用方仍然从 lib/format 引
export { formatPhoneAccount, isPhoneAccount, maskPhoneAccount } from '@shared/account'
