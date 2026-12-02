/**
 * 账号展示：平台有一部分账户只有手机号（手机号注册，没有邮箱）。
 *
 * 这些值可能来自 `phone` 字段，也可能历史上被归一化塞进了 `email`，
 * 所以判断要基于「值长什么样」，而不是来源字段。
 * 展示层统一走这里，避免把 `+8618317004274` 原样摊在界面上。
 */

/** 去掉国家码与分隔符，留下纯数字 */
function digitsOf(value: string): string {
  return value.replace(/[\s()-]/g, '').replace(/^\+?86/, '')
}

/** 是否手机号（中国大陆 11 位，可带 +86 / 86 前缀与空格、连字符） */
export function isPhoneAccount(value?: string): boolean {
  if (!value) return false
  return /^1[3-9]\d{9}$/.test(digitsOf(value))
}

/**
 * 窄位置（侧边栏）用：183****4274。
 * 不是手机号就原样返回——坐机、邮箱之类不该被切成 `010****6666`。
 */
export function maskPhoneAccount(value: string): string {
  if (!isPhoneAccount(value)) return value
  const digits = digitsOf(value)
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`
}

/** 完整但可读：+86 183 1700 4274（设置页与悬停提示用）；非手机号原样返回 */
export function formatPhoneAccount(value: string): string {
  if (!isPhoneAccount(value)) return value
  const digits = digitsOf(value)
  return `+86 ${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`
}
