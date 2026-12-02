import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createBackup, recordCreatedFile } from './backup.ts'
import { layoutFor } from './paths.ts'
import { planUninstall, revertForUninstall } from './uninstall-plan.ts'

function entry(backupId: string, targetId: string, createdAt: string): unknown {
  return {
    backupId,
    targetId,
    sourcePath: `C://fixture//${targetId}.json`,
    sha256: 'a'.repeat(64),
    createdAt,
    dir: `C://fixture//backups//${backupId}`
  }
}

async function sandbox(entries?: unknown[], raw?: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-uninstall-'))
  const layout = layoutFor(root)
  await mkdir(join(root), { recursive: true })

  if (raw !== undefined) {
    await writeFile(layout.manifestPath, raw)
  } else if (entries) {
    await writeFile(layout.manifestPath, JSON.stringify({ version: 1, entries }))
  }
  return root
}

test('每个目标只取最早一次记录（接入前的状态）', async () => {
  const root = await sandbox([
    entry('b1', 'claude', '2026-11-25T10:00:00.000Z'),
    entry('b2', 'claude-code', '2026-11-26T10:00:00.000Z'),
    entry('b3', 'claude', '2026-11-27T10:00:00.000Z')
  ])

  const plan = await planUninstall(root)

  assert.equal(plan.corrupt, undefined)
  assert.equal(plan.items.length, 2)
  // 正序扫描：claude 取 b1（最早，即接入前），claude-code 取 b2
  assert.deepEqual(
    plan.items.map((item) => [item.targetId, item.backupId]),
    [
      ['claude', 'b1'],
      ['claude-code', 'b2']
    ]
  )
  assert.equal(plan.items[0].label, 'Claude')

  await rm(root, { recursive: true, force: true })
})

test('接入时新建的文件带 created 标记', async () => {
  const root = await sandbox([
    {
      backupId: 'created-1',
      targetId: 'chatgpt',
      sourcePath: 'C:////fixture////config.toml',
      sha256: '',
      createdAt: '2026-11-27T10:00:00.000Z',
      dir: '',
      created: true
    }
  ])

  const plan = await planUninstall(root)

  assert.equal(plan.items.length, 1)
  assert.equal(plan.items[0].created, true)
  await rm(root, { recursive: true, force: true })
})

test('没有 manifest 时返回空清单，不视为损坏', async () => {
  const root = await sandbox()

  const plan = await planUninstall(root)

  assert.deepEqual(plan, { items: [] })
  await rm(root, { recursive: true, force: true })
})

test('manifest 损坏时标记 corrupt，绝不返回半截清单', async () => {
  const root = await sandbox(undefined, '{ "version": 1, "entries": [')

  const plan = await planUninstall(root)

  assert.equal(plan.corrupt, true)
  assert.deepEqual(plan.items, [])
  await rm(root, { recursive: true, force: true })
})

test('卸载前把配置还原到「接入之前」而不是上一次接入', async () => {
  const root = await sandbox()
  const cfg = join(root, 'cfg', 'settings.json')
  const original = '{\n  "env": { "KEEP": "1" }\n}\n'

  await mkdir(dirname(cfg), { recursive: true })
  await writeFile(cfg, original)

  // 第一次接入：备份原始文件，写入我们的密钥
  await createBackup({ userDataDir: root, targetId: 'claude-code', sourcePath: cfg })
  await writeFile(cfg, '{\n  "env": { "KEEP": "1", "ANTHROPIC_AUTH_TOKEN": "sk-first" }\n}\n')

  // 第二次接入（换密钥）：又产生一份备份，但这份已经带着上一把 key
  await createBackup({ userDataDir: root, targetId: 'claude-code', sourcePath: cfg })
  await writeFile(cfg, '{\n  "env": { "KEEP": "1", "ANTHROPIC_AUTH_TOKEN": "sk-second" }\n}\n')

  const result = await revertForUninstall(root)

  assert.deepEqual(result.reverted, ['claude-code'])
  assert.deepEqual(result.failed, [])
  assert.equal(await readFile(cfg, 'utf8'), original)

  await rm(root, { recursive: true, force: true })
})

test('接入时新建的配置文件，卸载时整份删除', async () => {
  const root = await sandbox()
  const cfg = join(root, 'cfg', 'settings.json')
  await mkdir(dirname(cfg), { recursive: true })
  await writeFile(cfg, '{\n  "env": { "ANTHROPIC_AUTH_TOKEN": "sk-ours" }\n}\n')
  await recordCreatedFile({ userDataDir: root, targetId: 'chatgpt', sourcePath: cfg })

  const result = await revertForUninstall(root)

  assert.deepEqual(result.reverted, ['chatgpt'])
  await assert.rejects(readFile(cfg, 'utf8'))

  // 幂等：文件已经不存在，再还原一次仍然成功
  const again = await revertForUninstall(root)
  assert.deepEqual(again.reverted, ['chatgpt'])

  await rm(root, { recursive: true, force: true })
})
