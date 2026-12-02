import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPrefs, setDisabled, setOption, setTheme } from './prefs.ts'

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-prefs-'))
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

test('偏好文件损坏时按默认值继续，不阻塞主流程', async () => {
  const dir = await sandbox()
  await writeFile(join(dir, 'prefs.json'), '{ broken')

  const prefs = await readPrefs(dir)
  assert.deepEqual(prefs, { version: 1, theme: 'system', options: {}, disabled: [] })

  await rm(dir, { recursive: true, force: true })
})
