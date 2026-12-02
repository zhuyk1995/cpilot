import type { LocalTargetId } from '../../shared/local'
import { readManifest } from './manifest.ts'
import { layoutFor } from './paths.ts'
import { revertBackup } from './revert.ts'
import { findTarget } from './targets.ts'

/**
 * 卸载 CPilot 前的还原清单。
 *
 * 取每个目标**最早一次**记录：那才是「接入 CPilot 之前」的状态。
 * 取最近一次是错的——第二次接入产生的备份里已经带着上一把密钥，
 * 卸载后配置仍指向一个即将被删除的 key。
 *
 * 这里只读不写，真正的还原与校验在 `main/uninstall.ts` 里做。
 */
export interface UninstallPlanItem {
  targetId: LocalTargetId
  label: string
  backupId: string
  createdAt: string
  sourcePath: string
  /** 接入时文件并不存在，恢复 = 删除它 */
  created?: boolean
}

export interface UninstallPlan {
  items: UninstallPlanItem[]
  /** manifest 存在但读不出来时为 true：此时拒绝继续卸载 */
  corrupt?: boolean
}

export async function planUninstall(userDataDir: string): Promise<UninstallPlan> {
  const layout = layoutFor(userDataDir)

  let entries
  try {
    entries = await readManifest(layout.manifestPath)
  } catch {
    return { items: [], corrupt: true }
  }

  const seen = new Set<string>()
  const items: UninstallPlanItem[] = []

  for (const entry of entries) {
    if (seen.has(entry.targetId)) continue
    seen.add(entry.targetId)

    items.push({
      targetId: entry.targetId as LocalTargetId,
      label: findTarget(entry.targetId as LocalTargetId)?.label ?? entry.targetId,
      backupId: entry.backupId,
      createdAt: entry.createdAt,
      sourcePath: entry.sourcePath,
      created: entry.created
    })
  }

  return { items }
}

export interface RevertOutcomeSummary {
  reverted: string[]
  failed: string[]
  /** 失败项的人话说明，直接拼进提示 */
  failures: string[]
}

/**
 * 按清单把每个目标的最近一次备份还原回去（带哈希校验，幂等）。
 * 卸载编排与「退出登录」都复用这一份：失败项不阻断其它目标，由调用方决定是否中止。
 */
export async function revertForUninstall(userDataDir: string): Promise<RevertOutcomeSummary> {
  const plan = await planUninstall(userDataDir)
  const reverted: string[] = []
  const failed: string[] = []
  const failures: string[] = []

  for (const item of plan.items) {
    const result = await revertBackup({ userDataDir, backupId: item.backupId })
    if (result.ok) {
      reverted.push(item.targetId)
      continue
    }
    failed.push(item.targetId)
    failures.push(`${item.label}：${result.failure?.message ?? '还原失败'}`)
  }

  return { reverted, failed, failures }
}
