/**
 * 「这次该给目标应用写什么模型」的唯一判定点。
 *
 * 三条规则按顺序，任何一条命中就返回：
 *   1. 没选过偏好 → 不接管，调用方沿用全局 gateway.model 的老行为。
 *   2. 配置里的 model 不是我们写的 → 用户手填的，永不动。
 *   3. 否则按偏好解析；解析不出来就不写（**不回退**到 gateway.model，
 *      否则会把一个用户没选过的旧全局模型写进去）。
 *
 * 第 2 条是「手填永不动」的唯一实现点：所有写入路径都必须经过这里，
 * 分散到各调用方各判一次必然漏掉一处。
 */

import type { ModelCatalog } from '../../shared/api'
import type { LocalReport, LocalTargetId } from '../../shared/local'
import {
  resolvePresetModel,
  TARGET_MODEL_PROTOCOL,
  type ModelPreferenceId
} from '../../shared/model-preset.ts'
import { readPrefs, setModelPreference, type Prefs } from './prefs.ts'

export type ModelPlanReason =
  | 'no-preference'
  | 'no-target'
  | 'no-catalog'
  | 'no-candidate'
  | 'user-model'

export interface ModelPlan {
  model?: string
  reason?: ModelPlanReason
  preference?: ModelPreferenceId
}

export function planModelFor(input: {
  prefs: Prefs
  targetId: LocalTargetId
  /** 应用配置文件里当前的 model（AccessSnapshot.model / LocalAppState.model） */
  currentModel?: string
  catalog: ModelCatalog | null
}): ModelPlan {
  const preference = input.prefs.modelPreference?.id
  if (!preference) return { reason: 'no-preference' }

  const current = input.currentModel?.trim()
  const ours = input.prefs.modelWrites?.[input.targetId]?.model
  if (current && current !== ours) return { reason: 'user-model' }

  const resolved = resolvePresetModel({
    preference,
    targetId: input.targetId,
    catalog: input.catalog
  })
  if (!resolved.model) return { reason: resolved.reason ?? 'no-candidate', preference }
  return { model: resolved.model, preference }
}

/**
 * 老用户已经有手填的模型：补一条「通用对话」偏好，让概览不再催他选。
 *
 * 只写偏好、不写应用配置，所以不会覆盖任何人的手填值；
 * 存在的意义仅仅是「已经配好的人不必再看引导」。
 */
export async function ensureLegacyModelPreference(
  userDataDir: string,
  report: Pick<LocalReport, 'apps'> | null
): Promise<void> {
  const prefs = await readPrefs(userDataDir)
  if (prefs.modelPreference) return

  const hasModel = (report?.apps ?? []).some(
    (app) => app.installed && app.model?.trim() && TARGET_MODEL_PROTOCOL[app.id]
  )
  if (!hasModel) return

  await setModelPreference(userDataDir, 'general', 'legacy-config', new Date().toISOString())
}
