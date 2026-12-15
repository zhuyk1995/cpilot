import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  alertPrefs,
  readPrefs,
  setAlertsEnabled,
  setChecklistDone,
  setWizardDone,
  setDisabled,
  setLastSeenVersion,
  setOption,
  setTheme,
  setModelPreference,
  recordModelWrite,
  dismissModelPreferencePrompt,
  writeAlertLog
} from './prefs.ts'

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'onekit-prefs-'))
}

test('文件不存在时返回默认偏好', async () => {
  const dir = await sandbox()
  const prefs = await readPrefs(dir)

  assert.deepEqual(prefs, { version: 1, theme: 'system', options: {}, disabled: [] })

  await rm(dir, { recursive: true, force: true })
})

test('可选项状态可持久化', async () => {
  const dir = await sandbox()
  await setOption(dir, 'claude', 'plugin-market', true)
  await setOption(dir, 'claude', 'zh-ui', false)

  const prefs = await readPrefs(dir)
  assert.equal(prefs.options.claude['plugin-market'], true)
  assert.equal(prefs.options.claude['zh-ui'], false)

  await rm(dir, { recursive: true, force: true })
})

test('重复设置同一开关是幂等的', async () => {
  const dir = await sandbox()
  await setOption(dir, 'claude', 'zh-ui', true)
  await setOption(dir, 'claude', 'zh-ui', true)

  const prefs = await readPrefs(dir)
  assert.deepEqual(prefs.options.claude, { 'zh-ui': true })

  await rm(dir, { recursive: true, force: true })
})

test('停用与恢复管理可切换', async () => {
  const dir = await sandbox()
  await setDisabled(dir, 'chatgpt', true)
  assert.deepEqual((await readPrefs(dir)).disabled, ['chatgpt'])

  await setDisabled(dir, 'chatgpt', true)
  assert.deepEqual((await readPrefs(dir)).disabled, ['chatgpt'])

  await setDisabled(dir, 'chatgpt', false)
  assert.deepEqual((await readPrefs(dir)).disabled, [])

  await rm(dir, { recursive: true, force: true })
})

test('外观偏好可持久化，非法值回落到跟随系统', async () => {
  const dir = await sandbox()
  await setTheme(dir, 'dark')
  assert.equal((await readPrefs(dir)).theme, 'dark')
  assert.equal((await readPrefs(dir)).options.claude, undefined)

  // 老版本文件没有 theme 字段，或被手改成不认识的值
  await writeFile(join(dir, 'prefs.json'), JSON.stringify({ version: 1, theme: 'solarized' }))
  assert.equal((await readPrefs(dir)).theme, 'system')

  await rm(dir, { recursive: true, force: true })
})

test('上次看过的版本可持久化，脏值视为未记录', async () => {
  const dir = await sandbox()
  assert.equal((await readPrefs(dir)).lastSeenVersion, undefined)

  await setLastSeenVersion(dir, '0.1.0-dev.202612021030.bc2b97c')
  assert.equal((await readPrefs(dir)).lastSeenVersion, '0.1.0-dev.202612021030.bc2b97c')
  // 不能把主题、停用列表写丢
  await setTheme(dir, 'dark')
  assert.equal((await readPrefs(dir)).lastSeenVersion, '0.1.0-dev.202612021030.bc2b97c')
  assert.equal((await readPrefs(dir)).theme, 'dark')

  await writeFile(join(dir, 'prefs.json'), JSON.stringify({ version: 1, lastSeenVersion: 42 }))
  assert.equal((await readPrefs(dir)).lastSeenVersion, undefined)

  await rm(dir, { recursive: true, force: true })
})

test('提醒默认开启，记录可写回', async () => {
  const dir = await sandbox()
  assert.deepEqual(alertPrefs(await readPrefs(dir)), { enabled: true, log: {} })

  await writeAlertLog(dir, { 'low-balance': '2026-12-02' })
  assert.deepEqual(alertPrefs(await readPrefs(dir)).log, { 'low-balance': '2026-12-02' })

  await setAlertsEnabled(dir, false)
  const prefs = await readPrefs(dir)
  assert.equal(alertPrefs(prefs).enabled, false)
  // 关掉开关不能把记录清掉，重新打开后当天仍然不重复提醒
  assert.deepEqual(alertPrefs(prefs).log, { 'low-balance': '2026-12-02' })

  // 手动改坏成非对象：按默认值处理，不崩
  await writeFile(join(dir, 'prefs.json'), JSON.stringify({ version: 1, alerts: 'oops' }))
  assert.deepEqual(alertPrefs(await readPrefs(dir)), { enabled: true, log: {} })

  await rm(dir, { recursive: true, force: true })
})

test('首次设置清单完成标记可持久化', async () => {
  const dir = await sandbox()
  assert.equal((await readPrefs(dir)).checklistDoneAt, undefined)

  await setChecklistDone(dir, '2026-12-02T03:00:00.000Z')
  assert.equal((await readPrefs(dir)).checklistDoneAt, '2026-12-02T03:00:00.000Z')

  // 空串/非字符串视为没完成，避免坏数据把清单永久藏起来
  await writeFile(join(dir, 'prefs.json'), JSON.stringify({ version: 1, checklistDoneAt: '' }))
  assert.equal((await readPrefs(dir)).checklistDoneAt, undefined)

  await rm(dir, { recursive: true, force: true })
})

test('向导完成标记与概览清单分开：清单自动完成不该让向导消失', async () => {
  const dir = await sandbox()
  // 老用户升级上来：概览清单早就自动写过了
  await setChecklistDone(dir, '2026-12-02T06:14:35.242Z')
  assert.equal((await readPrefs(dir)).wizardDoneAt, undefined, '清单完成不代表走过向导')

  await setWizardDone(dir, '2026-12-15T07:30:00.000Z')
  const prefs = await readPrefs(dir)
  assert.equal(prefs.wizardDoneAt, '2026-12-15T07:30:00.000Z')
  // 两个标记互不覆盖
  assert.equal(prefs.checklistDoneAt, '2026-12-02T06:14:35.242Z')

  // 空串/非字符串视为没走过，避免坏数据把向导永久藏起来
  await writeFile(join(dir, 'prefs.json'), JSON.stringify({ version: 1, wizardDoneAt: '' }))
  assert.equal((await readPrefs(dir)).wizardDoneAt, undefined)

  await rm(dir, { recursive: true, force: true })
})

test('偏好文件损坏时按默认值继续，不阻塞主流程', async () => {
  const dir = await sandbox()
  await writeFile(join(dir, 'prefs.json'), '{ broken')

  const prefs = await readPrefs(dir)
  assert.deepEqual(prefs, { version: 1, theme: 'system', options: {}, disabled: [] })

  await rm(dir, { recursive: true, force: true })
})

test('用途偏好可持久化，并带上来源与预设版本', async () => {
  const dir = await sandbox()
  assert.equal((await readPrefs(dir)).modelPreference, undefined)

  await setModelPreference(dir, 'coding', 'onboarding', '2026-12-15T00:00:00.000Z')
  const prefs = await readPrefs(dir)
  assert.equal(prefs.modelPreference?.id, 'coding')
  assert.equal(prefs.modelPreference?.source, 'onboarding')
  assert.equal(prefs.modelPreference?.chosenAt, '2026-12-15T00:00:00.000Z')
  assert.ok(prefs.modelPreference?.presetVersion)

  await rm(dir, { recursive: true, force: true })
})

test('偏好 id 不认识或缺时间：整段丢弃', async () => {
  const dir = await sandbox()
  await writeFile(
    join(dir, 'prefs.json'),
    JSON.stringify({ version: 1, modelPreference: { id: 'nope', chosenAt: '2026-12-15T00:00:00Z' } })
  )
  assert.equal((await readPrefs(dir)).modelPreference, undefined)

  // 有 id 没时间：半截记录比没有更糟，写入路径会以为用户选过
  await writeFile(
    join(dir, 'prefs.json'),
    JSON.stringify({ version: 1, modelPreference: { id: 'coding', chosenAt: '' } })
  )
  assert.equal((await readPrefs(dir)).modelPreference, undefined)

  await rm(dir, { recursive: true, force: true })
})

test('写入记录里模型名为空的项被丢弃，其它项保留', async () => {
  const dir = await sandbox()
  await writeFile(
    join(dir, 'prefs.json'),
    JSON.stringify({
      version: 1,
      modelWrites: {
        'claude-code': { model: '', at: '2026-12-15T00:00:00Z' },
        chatgpt: { model: 'gpt-5.6-sol', at: '2026-12-15T00:00:00Z' }
      }
    })
  )
  const prefs = await readPrefs(dir)
  assert.equal(prefs.modelWrites?.['claude-code'], undefined)
  assert.equal(prefs.modelWrites?.chatgpt?.model, 'gpt-5.6-sol')

  await rm(dir, { recursive: true, force: true })
})

test('记录写入与「不用了」互不覆盖', async () => {
  const dir = await sandbox()
  await recordModelWrite(dir, 'claude-code', 'claude-opus-5-5', '2026-12-15T00:00:00Z')
  await dismissModelPreferencePrompt(dir, '2026-12-16T00:00:00Z')

  const prefs = await readPrefs(dir)
  assert.equal(prefs.modelWrites?.['claude-code']?.model, 'claude-opus-5-5')
  assert.equal(prefs.modelPreferencePromptDismissedAt, '2026-12-16T00:00:00Z')

  await rm(dir, { recursive: true, force: true })
})
