import assert from 'node:assert/strict'
import test from 'node:test'
import type { LocalAppState, LocalTargetId } from './local.ts'
import { needsProvision } from './provision.ts'

function state(id: LocalTargetId, patch: Partial<LocalAppState> = {}): LocalAppState {
  return {
    id,
    label: id,
    installed: true,
    configExists: false,
    connected: false,
    ...patch
  }
}

test('已安装且未接入的应用需要配置', () => {
  assert.equal(needsProvision(state('claude-code')), true)
  assert.equal(needsProvision(state('claude-code'), { only: 'claude-code' }), true)
})

test('未安装的一律不写', () => {
  assert.equal(needsProvision(state('claude-code', { installed: false })), false)
})

test('已接入的默认不动，只有 force 才重写', () => {
  const connected = state('chatgpt', { connected: true })
  assert.equal(needsProvision(connected), false)
  assert.equal(needsProvision(connected, { force: true }), true)
})

test('DeepSeek / AIGC Studio 在应用内自配；Loop 与 CallFans Lite 可写入', () => {
  assert.equal(needsProvision(state('deepseek')), false)
  assert.equal(needsProvision(state('aigc-studio')), false)
  assert.equal(needsProvision(state('aigc-studio'), { force: true }), false)
  // 这两个有自己的配置文件，未接入时需要写
  assert.equal(needsProvision(state('loop')), true)
  assert.equal(needsProvision(state('callfans-lite')), true)
})

test('only 只命中指定应用', () => {
  assert.equal(needsProvision(state('claude'), { only: 'claude-code' }), false)
})
