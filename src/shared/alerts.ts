/**
 * 余额 / 预算提醒：判定 + 去重 + 执行流程。
 *
 * 全部是纯函数（依赖由调用方注入），主进程只负责取数、弹系统通知、落盘，
 * 这样规则可以在单测里跑，不用起 Electron。
 *
 * 口径说明：
 *   - 「可用不足 N 天」用的是概览里的 monthDaysLeft（余额 ÷ 最近日均），
 *     没有消耗时它是 0，但那不代表「0 天」，所以必须先确认 monthCost > 0。
 *   - 「预算」用月初额度 = 当前余额 + 本月已消耗。entitlements 只给可用余额，
 *     没有套餐额度，这是唯一有意义的「本月总量」口径。
 */

export type AlertKind = 'low-balance' | 'budget'

export interface AlertSnapshot {
  /** 当前可用余额（积分） */
  balance: number
  /** 本月已消耗（积分） */
  monthCost: number
  /** 按最近日均估算还能用几天；无消耗时调用方给 0 */
  monthDaysLeft: number
}

export interface Alert {
  kind: AlertKind
  title: string
  body: string
}

export interface AlertThresholds {
  /** 余额低于这个数就提醒（积分） */
  balance: number
  /** 预计可用天数低于这个值就提醒 */
  daysLeft: number
  /** 本月额度用掉这个比例就提醒 */
  budgetRatio: number
}

export const ALERT_THRESHOLDS: AlertThresholds = {
  balance: 50,
  daysLeft: 3,
  budgetRatio: 0.8
}

/** kind → 最近一次提醒的日期（YYYY-MM-DD，本机时区） */
export type AlertLog = Record<string, string>

export const DEFAULT_ALERT_LOG: AlertLog = {}

function money(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/** 本机时区的「今天」，用于「同一状态一天一条」 */
export function dayKey(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * 按紧急程度返回一条提醒：余额不足优先于预算。
 * 一次只发一条——两条系统通知叠在一起只会让人关掉通知。
 */
export function evaluateAlert(
  input: AlertSnapshot,
  thresholds: AlertThresholds = ALERT_THRESHOLDS
): Alert | null {
  const balance = Number(input.balance)
  // 数据缺失或异常时不打扰
  if (!Number.isFinite(balance) || balance < 0) return null

  const monthCost = Math.max(0, Number(input.monthCost) || 0)
  const days = Number(input.monthDaysLeft)
  const spending = monthCost > 0
  const lowBalance = balance < thresholds.balance
  const fewDays = spending && Number.isFinite(days) && days < thresholds.daysLeft

  if (lowBalance || fewDays) {
    const estimate = spending && Number.isFinite(days) ? `，按最近消耗约可用 ${days} 天` : ''
    return {
      kind: 'low-balance',
      title: lowBalance ? `余额不足 ${thresholds.balance} 积分` : `余额预计不足 ${thresholds.daysLeft} 天`,
      body: `当前余额 ${money(balance)} 积分${estimate}。点此打开概览，充值后即可继续使用。`
    }
  }

  const budget = balance + monthCost
  const ratio = budget > 0 ? monthCost / budget : 0
  if (ratio >= thresholds.budgetRatio) {
    return {
      kind: 'budget',
      title: `本月额度已用 ${Math.round(ratio * 100)}%`,
      body: `本月已消耗 ${money(monthCost)} 积分，余额 ${money(balance)} 积分（以月初额度为 100%）。点此打开概览。`
    }
  }

  return null
}

export function shouldNotify(kind: AlertKind, log: AlertLog, today: string): boolean {
  return log[kind] !== today
}

export function markNotified(log: AlertLog, kind: AlertKind, today: string): AlertLog {
  return { ...log, [kind]: today }
}

export interface AlertCheckDeps {
  now: () => Date
  /** 读偏好：是否开启 + 上次提醒记录 */
  read: () => Promise<{ enabled: boolean; log: AlertLog }>
  /** 写回提醒记录（只在真的弹出去之后写） */
  write: (log: AlertLog) => Promise<void>
  /** 取当前余额快照；未登录 / 接口失败返回 null */
  load: () => Promise<AlertSnapshot | null>
  /** 真正弹通知，返回是否成功（不支持通知的环境返回 false） */
  notify: (alert: Alert) => boolean
  logger?: (line: string) => void
  thresholds?: AlertThresholds
}

/** 一次检查：可能什么都不做。返回真正弹出去的那条提醒。 */
export async function runAlertCheck(deps: AlertCheckDeps): Promise<Alert | null> {
  const { enabled, log } = await deps.read()
  if (!enabled) return null

  const snapshot = await deps.load()
  if (!snapshot) return null

  const alert = evaluateAlert(snapshot, deps.thresholds)
  if (!alert) return null

  const today = dayKey(deps.now())
  if (!shouldNotify(alert.kind, log, today)) {
    deps.logger?.(`skip ${alert.kind}: already notified today`)
    return null
  }

  if (!deps.notify(alert)) {
    // 通知不可用（系统关闭 / 平台不支持）时不写记录，下次还有机会
    deps.logger?.(`notify unavailable for ${alert.kind}`)
    return null
  }

  await deps.write(markNotified(log, alert.kind, today))
  deps.logger?.(`sent ${alert.kind}`)
  return alert
}
