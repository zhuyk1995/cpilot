import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeviceIdError, buildKeyName, getOrCreateDeviceId } from './device.ts'

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-device-'))
}

test('首次调用生成 UUID v4 与 6 位短指纹', async () => {
  const dir = await sandbox()
  const identity = await getOrCreateDeviceId(dir)

  assert.match(identity.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  assert.equal(identity.short, identity.id.replace(/-/g, '').slice(0, 6))
  assert.equal(identity.short.length, 6)

  const saved = JSON.parse(await readFile(join(dir, 'device.json'), 'utf8')) as { id: string }
  assert.equal(saved.id, identity.id)

  await rm(dir, { recursive: true, force: true })
})

test('二次调用返回同一编号（持久化，不可变）', async () => {
  const dir = await sandbox()
  const first = await getOrCreateDeviceId(dir)
  const second = await getOrCreateDeviceId(dir)

  assert.equal(second.id, first.id)
  assert.equal(second.short, first.short)

  await rm(dir, { recursive: true, force: true })
})

test('文件损坏时显式报错，不静默重建', async () => {
  const dir = await sandbox()
  await writeFile(join(dir, 'device.json'), '{ "id": "not-a-uuid"')

  await assert.rejects(() => getOrCreateDeviceId(dir), DeviceIdError)

  await rm(dir, { recursive: true, force: true })
})

test('密钥命名规则包含设备名与短指纹', async () => {
  const dir = await sandbox()
  const identity = await getOrCreateDeviceId(dir)

  const name = buildKeyName('CPilot', 'Claude', 'DESKTOP-TEST', identity)
  assert.equal(name, `CPilot · Claude · DESKTOP-TEST · ${identity.short}`)

  await rm(dir, { recursive: true, force: true })
})
