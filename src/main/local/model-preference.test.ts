import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelCatalog, ModelInfo } from '../../shared/api.ts'
import type { LocalReport } from '../../shared/local.ts'
import { ensureLegacyModelPreference, planModelFor } from './model-preference.ts'
import { readPrefs, setModelPreference, type Prefs } from './prefs.ts'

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

const CATALOG = catalogOf([
  ['claude-opus-5-5', 'anthropic'],
  ['claude-sonnet-5-5', 'anthropic'],
  ['claude-haiku-5-5', 'anthropic'],
  ['gpt-6-1-sol', 'openai'],
  ['gpt-5.6-sol', 'openai'],
  ['gpt-5.6-luna', 'openai']
])

const AT = '2026-12-15T00:00:00.000Z'

function prefsWith(patch: Partial<Prefs> = {}): Prefs {
  return { version: 1, theme: 'system', options: {}, disabled: [], ...patch }
}

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'onekit-model-preference-'))
}

test('没选过偏好：不接管，交给调用方沿用全局默认模型', () => {
  assert.deepEqual(
    planModelFor({ prefs: prefsWith(), targetId: 'claude-code', catalog: CATALOG }),
    { reason: 'no-preference' }
  )
})

test('手填的模型永不被覆盖', () => {
  const prefs = prefsWith({
    modelPreference: { id: 'coding', chosenAt: AT, source: 'onboarding', presetVersion: 'v' }
  })
  const plan = planModelFor({
    prefs,
    targetId: 'claude-code',
    currentModel: 'my-own-model',
    catalog: CATALOG
  })
  assert.deepEqual(plan, { reason: 'user-model' })
  assert.equal(plan.model, undefined)
})

test('我们自己写过的模型可以再写一次', () => {
  const prefs = prefsWith({
    modelPreference: { id: 'coding', chosenAt: AT, source: 'onboarding', presetVersion: 'v' },
    modelWrites: { 'claude-code': { model: 'claude-opus-5-5', at: AT } }
  })
  const plan = planModelFor({
    prefs,
    targetId: 'claude-code',
    currentModel: 'claude-opus-5-5',
    catalog: CATALOG
  })
  assert.equal(plan.model, 'claude-opus-5-5')
  assert.equal(plan.preference, 'coding')
})

test('配置里为空：按偏好解析（首次写入）', () => {
  const prefs = prefsWith({
    modelPreference: { id: 'fast', chosenAt: AT, source: 'settings', presetVersion: 'v' }
  })
  const plan = planModelFor({ prefs, targetId: 'chatgpt', currentModel: '   ', catalog: CATALOG })
  assert.equal(plan.model, 'gpt-5.6-luna')
})

test('解析不出候选时不回退到全局模型', () => {
  const prefs = prefsWith({
    modelPreference: { id: 'coding', chosenAt: AT, source: 'onboarding', presetVersion: 'v' }
  })
  const plan = planModelFor({ prefs, targetId: 'claude-code', catalog: null })
  assert.deepEqual(plan, { reason: 'no-catalog', preference: 'coding' })
  assert.equal(plan.model, undefined)
})

test('老用户已有模型时补一条通用偏好，且不改写模型记录', async () => {
  const dir = await sandbox()
  const report = {
    platform: 'win32',
    scannedAt: AT,
    durationMs: 1,
    apps: [
      {
        id: 'claude-code',
        label: 'Claude Code',
        installed: true,
        configExists: true,
        connected: true,
        model: 'claude-sonnet-5-5'
      }
    ]
  } as LocalReport

  await ensureLegacyModelPreference(dir, report)
  const prefs = await readPrefs(dir)
  assert.equal(prefs.modelPreference?.id, 'general')
  assert.equal(prefs.modelPreference?.source, 'legacy-config')
  // 只写偏好：写入记录保持为空，所以下次写入仍会被判成 user-model 而不覆盖
  assert.equal(prefs.modelWrites, undefined)

  await rm(dir, { recursive: true, force: true })
})

test('已有偏好时 legacy 补齐不覆盖用户的选择', async () => {
  const dir = await sandbox()
  await setModelPreference(dir, 'coding', 'onboarding', AT)
  await ensureLegacyModelPreference(dir, {
    platform: 'win32',
    scannedAt: AT,
    durationMs: 1,
    apps: [
      {
        id: 'chatgpt',
        label: 'ChatGPT',
        installed: true,
        configExists: true,
        connected: true,
        model: 'gpt-5.6-sol'
      }
    ]
  } as LocalReport)

  const prefs = await readPrefs(dir)
  assert.equal(prefs.modelPreference?.id, 'coding')
  assert.equal(prefs.modelPreference?.source, 'onboarding')

  await rm(dir, { recursive: true, force: true })
})

test('没有可写目标装好时不补偏好', async () => {
  const dir = await sandbox()
  await writeFile(join(dir, 'prefs.json'), `${JSON.stringify({ version: 1 })}\n`, 'utf8')
  await ensureLegacyModelPreference(dir, {
    platform: 'win32',
    scannedAt: AT,
    durationMs: 1,
    apps: [
      // Claude 桌面端不在 TARGET_MODEL_PROTOCOL 里：它有模型也不代表我们写过
      {
        id: 'claude',
        label: 'Claude',
        installed: true,
        configExists: true,
        connected: true,
        model: 'claude-opus-5-5'
      }
    ]
  } as LocalReport)

  const prefs = await readPrefs(dir)
  assert.equal(prefs.modelPreference, undefined)

  await rm(dir, { recursive: true, force: true })
})
