/**
 * 「这个应用要不要重启才能读到新配置」的唯一判定点。
 *
 * 为什么不能只看「进程在不在跑」：那条规则永远为真——用户点完重启、新进程起来了，
 * 提示还挂着，于是界面上出现「重启后仍然提示需要重启」。
 *
 * 真实依据是时间先后：我们最后一次写配置的时间 与 当前实例启动的时间。
 *   写入 > 启动  → 这个实例没读到，需要重启
 *   写入 ≤ 启动  → 启动时就已经是新配置，不必再提示
 *
 * 只放纯函数：主进程（探测 / 自动配置）与渲染进程都要用同一份判断。
 */

export interface RestartEvidence {
  /** 目标当前是否有进程在跑 */
  running?: boolean
  /** 当前实例最早那个进程的启动时间（毫秒时间戳）；拿不到时为空 */
  runningSince?: number
  /** 我们最后一次把接入配置写进这个应用的时间（毫秒时间戳）；从没写过时为空 */
  lastWriteAt?: number
}

export function needsRestartFor(evidence: RestartEvidence): boolean {
  if (!evidence.running) return false
  // 从没写过配置：没有「改动」可谈，不能凭「在跑」就要求重启
  if (evidence.lastWriteAt === undefined) return false
  // 拿不到启动时间（PowerShell 被禁用等）：只能保守地提示，否则用户永远不知道生效没有
  if (evidence.runningSince === undefined) return true
  return evidence.runningSince < evidence.lastWriteAt
}

/** 毫秒时间戳：解析失败按「没记过」处理，绝不让坏数据变成「永远提示重启」 */
export function timeOf(iso: string | undefined): number | undefined {
  if (!iso) return undefined
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : undefined
}
