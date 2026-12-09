import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { availableBytes } from './disk-space.ts'

test('目录还不存在时向上找卷，不再返回 undefined', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-disk-missing-'))
  const missing = join(root, 'downloads')
  try {
    // 前提：裸 statfs 对不存在的路径确实失败（这正是首装漏检的成因）
    await assert.rejects(statfs(missing))

    const bytes = await availableBytes(missing)
    assert.equal(typeof bytes, 'number')
    assert.ok((bytes ?? 0) > 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('存在的目录直接返回可用空间', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-disk-'))
  try {
    const bytes = await availableBytes(dir)
    assert.ok((bytes ?? 0) > 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
