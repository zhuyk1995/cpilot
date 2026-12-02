import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clearAgentState } from './agent-state.ts'

test('清掉密钥、会话、网关默认值与应用档案，保留日志', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-state-'))
  for (const file of ['vault.bin', 'auth.bin', 'gateway.json', 'prefs.json']) {
    await writeFile(join(root, file), '{}')
  }
  await mkdir(join(root, 'apps'), { recursive: true })
  await writeFile(join(root, 'apps', 'legacy-profile.json'), '{}')
  await mkdir(join(root, 'logs'), { recursive: true })

  const result = await clearAgentState(root)

  assert.deepEqual(result.removed.sort(), ['apps/', 'auth.bin', 'gateway.json', 'vault.bin'].sort())
  for (const gone of ['vault.bin', 'auth.bin', 'gateway.json', 'apps']) {
    assert.equal(existsSync(join(root, gone)), false, `${gone} 应被删除`)
  }
  assert.equal(existsSync(join(root, 'prefs.json')), true, '界面偏好不属于 agent 配置')
  assert.equal(existsSync(join(root, 'logs')), true, '日志保留')

  await rm(root, { recursive: true, force: true })
})

test('重复清理幂等，不报错', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-state-'))

  const first = await clearAgentState(root)
  const second = await clearAgentState(root)

  assert.deepEqual(first.removed, [])
  assert.deepEqual(second.removed, [])
  await rm(root, { recursive: true, force: true })
})
