/**
 * 「用途偏好 → 目标模型」的纯映射。
 *
 * 为什么需要它：`gateway.model` 出厂为空，而应用拿自己的默认模型去请求平台，
 * 平台的目录（几十个 id）与应用内置默认并不对齐，新装用户第一次对话就报「模型不存在」。
 * 这里把「用户说自己主要干什么」翻成一份确定存在于平台目录里的模型 id，
 * 由主进程写进需要 `model` 的应用。
 *
 * 不写死在应用侧的原因：同一份偏好对不同协议的目标要给出不同的 id
 * （Claude Code 吃 anthropic 协议，ChatGPT / CallFans Lite 吃 openai 协议），
 * 写错协议应用直接不可用，因此协议归属只允许在 TARGET_MODEL_PROTOCOL 里定义一次。
 *
 * 只放纯数据与纯函数：渲染进程与主进程共用，不引入 Node 或 Electron 依赖。
 */

import type { ModelCatalog } from './api'
import type { LocalTargetId } from './local'

export type ModelPreferenceId = 'coding' | 'general' | 'fast'

export const MODEL_PREFERENCE_IDS: ModelPreferenceId[] = ['coding', 'general', 'fast']

/** 没选过时的默认值：覆盖面最广，两个协议的主选都是当前的「全能」型号 */
export const DEFAULT_MODEL_PREFERENCE: ModelPreferenceId = 'general'

/** 预设表版本：偏好落盘时记下来，将来换表能识别出老偏好 */
export const MODEL_PRESET_VERSION = '2026-12-15'

/**
 * 目标应用需要的协议；写错协议应用直接不可用。
 *
 * 不在表里的目标（Claude 桌面端 / Loop / DeepSeek / AIGC Studio）本期不写模型：
 * 它们的接入方式各自不同，乱写 model 只会把能用的配置改坏。
 */
export const TARGET_MODEL_PROTOCOL: Partial<Record<LocalTargetId, 'anthropic' | 'openai'>> = {
  'claude-code': 'anthropic',
  chatgpt: 'openai',
  'callfans-lite': 'openai'
}

/**
 * 本期会消费我们写入的 model 的目标；界面据此判断是否展示偏好选择
 * （一个可写的都没装时，问「你主要用 AI 做什么」纯属浪费一次点击）。
 */
export const WRITABLE_MODEL_TARGETS: LocalTargetId[] = ['claude-code', 'chatgpt', 'callfans-lite']

/**
 * 每种偏好在两种协议下的候选，按优先级排列。
 * 第二项是次选：目录里主选下架时自动落过去，两个都没有才算无候选。
 */
export const MODEL_PRESETS: Record<
  ModelPreferenceId,
  Record<'anthropic' | 'openai', string[]>
> = {
  coding: {
    anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5'],
    openai: ['gpt-6-1-sol', 'gpt-5.6-sol']
  },
  general: {
    anthropic: ['claude-sonnet-5-5', 'claude-opus-5-5'],
    openai: ['gpt-5.6-sol', 'gpt-6-1-sol']
  },
  fast: {
    anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    openai: ['gpt-5.6-luna', 'gpt-5.6-sol']
  }
}

export function isModelPreferenceId(value: unknown): value is ModelPreferenceId {
  return typeof value === 'string' && (MODEL_PREFERENCE_IDS as string[]).includes(value)
}

export interface PresetResolution {
  model?: string
  reason?: 'no-target' | 'no-catalog' | 'no-candidate'
}

/**
 * 按偏好与目标解析出一个「目录里确实可用」的模型 id。
 *
 * 三道门槛缺一不可：id 对得上、协议对得上、`mode === 'chat'`。
 * 只比 id 会让一个被平台改成 embedding 的模型继续被写进对话应用。
 */
export function resolvePresetModel(input: {
  preference: ModelPreferenceId
  targetId: LocalTargetId
  catalog: ModelCatalog | null
}): PresetResolution {
  const protocol = TARGET_MODEL_PROTOCOL[input.targetId]
  if (!protocol) return { reason: 'no-target' }
  if (!input.catalog) return { reason: 'no-catalog' }

  const candidates = MODEL_PRESETS[input.preference][protocol]
  for (const id of candidates) {
    const hit = input.catalog.models.find((model) => model.id === id)
    if (hit && hit.protocol === protocol && hit.mode === 'chat') return { model: id }
  }
  return { reason: 'no-candidate' }
}
