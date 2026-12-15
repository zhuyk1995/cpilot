import assert from 'node:assert/strict'
import test from 'node:test'
import type { ModelCatalog, ModelInfo } from './api.ts'
import {
  MODEL_PRESETS,
  MODEL_PREFERENCE_IDS,
  TARGET_MODEL_PROTOCOL,
  WRITABLE_MODEL_TARGETS,
  isModelPreferenceId,
  resolvePresetModel
} from './model-preset.ts'
import type { LocalTargetId } from './local.ts'

/**
 * 映射与协议：这是「模型不存在」那个缺陷的核心判断，出错的表现是应用直接不可用。
 * fixture 只用 id / protocol / mode 三个字段，其它字段与本次判断无关。
 */
function catalogOf(entries: Array<[string, string]>): ModelCatalog {
  return {
    updatedAt: '2026-12-15T00:00:00.000Z',
    currency: 'USD',
    creditsPerUsd: 7.2,
    models: entries.map(
      ([id, protocol]): ModelInfo => ({
        id,
        family: id,
        ownedBy: 'platform',
        protocol,
        mode: 'chat',
        discountRatio: null
      })
    )
  }
}

const FULL = catalogOf([
  ['claude-opus-5-5', 'anthropic'],
  ['claude-sonnet-5-5', 'anthropic'],
  ['claude-haiku-5-5', 'anthropic'],
  ['gpt-6-1-sol', 'openai'],
  ['gpt-5.6-sol', 'openai'],
  ['gpt-5.6-luna', 'openai']
])

test('写代码偏好：Claude Code 取 opus，ChatGPT 取 gpt-6-1-sol', () => {
  assert.equal(
    resolvePresetModel({ preference: 'coding', targetId: 'claude-code', catalog: FULL }).model,
    'claude-opus-5-5'
  )
  assert.equal(
    resolvePresetModel({ preference: 'coding', targetId: 'chatgpt', catalog: FULL }).model,
    'gpt-6-1-sol'
  )
})

test('主选下架时落到次选', () => {
  const withoutOpus = catalogOf([
    ['claude-sonnet-5-5', 'anthropic'],
    ['claude-haiku-5-5', 'anthropic'],
    ['gpt-5.6-sol', 'openai']
  ])
  assert.equal(
    resolvePresetModel({ preference: 'coding', targetId: 'claude-code', catalog: withoutOpus }).model,
    'claude-sonnet-5-5'
  )
})

test('候选全都不在目录里时返回 no-candidate 且没有 model', () => {
  const noClaude = catalogOf([['gpt-5.6-sol', 'openai']])
  const result = resolvePresetModel({
    preference: 'coding',
    targetId: 'claude-code',
    catalog: noClaude
  })
  assert.equal(result.reason, 'no-candidate')
  assert.equal(result.model, undefined)
})

test('协议不匹配的模型永远不会被写进另一个协议的目标', () => {
  // 目录里同名的 id 挂错协议：宁可 no-candidate，也不能把 anthropic 模型给 chatgpt
  const mismatched = catalogOf([
    ['claude-opus-5-5', 'openai'],
    ['gpt-6-1-sol', 'anthropic']
  ])
  const anthropic = resolvePresetModel({
    preference: 'coding',
    targetId: 'claude-code',
    catalog: mismatched
  })
  const openai = resolvePresetModel({
    preference: 'coding',
    targetId: 'chatgpt',
    catalog: mismatched
  })
  assert.equal(anthropic.model, undefined)
  assert.equal(openai.model, undefined)
})

test('每个可写目标的返回值都与该目标协议一致', () => {
  for (const targetId of WRITABLE_MODEL_TARGETS) {
    const protocol = TARGET_MODEL_PROTOCOL[targetId]
    assert.ok(protocol, `${targetId} 必须有协议归属`)
    for (const preference of MODEL_PREFERENCE_IDS) {
      const { model } = resolvePresetModel({ preference, targetId, catalog: FULL })
      assert.ok(model, `${targetId} / ${preference} 应解析出模型`)
      const hit = FULL.models.find((item) => item.id === model)
      assert.equal(hit?.protocol, protocol, `${targetId} 拿到了错协议的 ${model}`)
      assert.equal(hit?.mode, 'chat')
    }
  }
})

test('没有协议归属的目标不写模型', () => {
  assert.deepEqual(resolvePresetModel({ preference: 'coding', targetId: 'loop', catalog: FULL }), {
    reason: 'no-target'
  })
  // 不在映射表里的目标，即使目录可用也不该被写
  const other: LocalTargetId = 'claude'
  assert.equal(resolvePresetModel({ preference: 'coding', targetId: other, catalog: FULL }).model, undefined)
})

test('目录拿不到时返回 no-catalog', () => {
  assert.deepEqual(resolvePresetModel({ preference: 'general', targetId: 'chatgpt', catalog: null }), {
    reason: 'no-catalog'
  })
})

test('预设表里的每个 id 都在本期目录中（下架就该改表）', () => {
  for (const preference of MODEL_PREFERENCE_IDS) {
    for (const [protocol, ids] of Object.entries(MODEL_PRESETS[preference])) {
      for (const id of ids) {
        const hit = FULL.models.find((model) => model.id === id)
        assert.ok(hit, `预设 ${preference}/${protocol} 的 ${id} 不在目录里`)
        assert.equal(hit.protocol, protocol, `预设 ${id} 的协议与目录不一致`)
      }
    }
  }
})

test('isModelPreferenceId 只认三个已知值', () => {
  assert.equal(isModelPreferenceId('coding'), true)
  assert.equal(isModelPreferenceId('general'), true)
  assert.equal(isModelPreferenceId('fast'), true)
  assert.equal(isModelPreferenceId('nope'), false)
  assert.equal(isModelPreferenceId(undefined), false)
  assert.equal(isModelPreferenceId(1), false)
})
