import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LocalTargetId } from '../../shared/local'
import { applyTargets, diffLines } from './apply.ts'
import { layoutFor } from './paths.ts'
import { readManifest } from './manifest.ts'
import type { LocalTarget } from './targets.ts'

const VALUES = { baseUrl: 'https://api.example.test', token: 'sk-test-token' }

/** 影子目标：把配置路径指到临时目录，绝不触碰真实 ~/.claude（风险 R2） */
function fakeTarget(configPath: string, overrides: Partial<LocalTarget> = {}): LocalTarget {
  return {
    id: 'claude-code' as LocalTargetId,
    label: 'Claude Code',
    binaries: [],
    executables: [],
    versionArgs: [],
    versionPattern: /(\d+\.\d+\.\d+)/,
    configFiles: [configPath],
    configFormat: 'json',
    managedKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'],
    ...overrides
  }
}

async function sandbox(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cpilot-apply-'))
}

test('配置文件不存在时创建它并写入受管键', async () => {
  const root = await sandbox()
  const configPath = join(root, 'cfg', 'settings.json')

  const result = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [fakeTarget(configPath)]
  })

  assert.equal(result.ok, true)
  assert.equal(result.backupId, undefined) // 新建文件无需备份
  assert.equal(result.diffs[0].changed, true)

  const parsed = JSON.parse(await readFile(configPath, 'utf8')) as { env: Record<string, string> }
  assert.equal(parsed.env['ANTHROPIC_BASE_URL'], VALUES.baseUrl)
  assert.equal(parsed.env['ANTHROPIC_AUTH_TOKEN'], VALUES.token)

  await rm(root, { recursive: true, force: true })
})

test('重复 apply 相同值不写盘也不产生新备份（幂等）', async () => {
  const root = await sandbox()
  const configPath = join(root, 'settings.json')
  await writeFile(configPath, '{\n  "theme": "dark"\n}\n')

  const first = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [fakeTarget(configPath)]
  })
  const second = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [fakeTarget(configPath)]
  })

  assert.equal(first.ok, true)
  assert.equal(first.backupId !== undefined, true)
  assert.equal(second.ok, true)
  assert.equal(second.diffs[0].changed, false)
  assert.equal(second.backupId, undefined)

  const layout = layoutFor(join(root, 'userdata'))
  assert.equal((await readdir(layout.backupsRoot)).length, 1)
  assert.equal((await readManifest(layout.manifestPath)).length, 1)

  await rm(root, { recursive: true, force: true })
})

test('写入保留用户已有配置，受管段之外逐字节不变', async () => {
  const root = await sandbox()
  const configPath = join(root, 'settings.json')
  const original = [
    '{',
    '  "theme": "dark",',
    '  "env": {',
    '    "KEEP_ME": "yes"',
    '  },',
    '  "permissions": { "allow": ["Read"] }',
    '}',
    ''
  ].join('\n')
  await writeFile(configPath, original)

  const result = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [fakeTarget(configPath)]
  })

  assert.equal(result.ok, true)

  const written = await readFile(configPath, 'utf8')
  assert.ok(written.includes('"theme": "dark"'))
  assert.ok(written.includes('"KEEP_ME": "yes"'))
  assert.ok(written.includes('"permissions": { "allow": ["Read"] }'))
  assert.ok(written.includes('"ANTHROPIC_BASE_URL": "https://api.example.test"'))
  // 未改动的行保持原样
  assert.equal(written.split('\n')[1], '  "theme": "dark",')

  await rm(root, { recursive: true, force: true })
})

test('配置文件损坏时拒绝写入，且文件保持原样', async () => {
  const root = await sandbox()
  const configPath = join(root, 'settings.json')
  const broken = '{ "env": {'
  await writeFile(configPath, broken)

  const result = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [fakeTarget(configPath)]
  })

  assert.equal(result.ok, false)
  assert.equal(result.failure?.code, 'PARSE_FAILED')
  assert.equal(await readFile(configPath, 'utf8'), broken)

  await rm(root, { recursive: true, force: true })
})

test('TOML 目标按段写入', async () => {
  const root = await sandbox()
  const configPath = join(root, 'config.toml')
  await writeFile(configPath, 'model = "gpt-5"\n')

  const result = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [
      fakeTarget(configPath, {
        configFormat: 'toml',
        configSection: 'shell_environment_policy.set'
      })
    ]
  })

  assert.equal(result.ok, true)
  const written = await readFile(configPath, 'utf8')
  assert.ok(written.startsWith('model = "gpt-5"'))
  assert.ok(written.includes('[shell_environment_policy.set]'))
  assert.ok(written.includes('ANTHROPIC_BASE_URL = "https://api.example.test"'))

  await rm(root, { recursive: true, force: true })
})

test('未登记配置文件路径的目标返回 NOT_CONFIGURABLE', async () => {
  const root = await sandbox()

  const result = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude'],
    values: VALUES,
    targets: [fakeTarget('', { id: 'claude' as LocalTargetId, label: 'Claude', configFiles: [] })]
  })

  assert.equal(result.ok, false)
  assert.equal(result.failure?.code, 'NOT_CONFIGURABLE')

  await rm(root, { recursive: true, force: true })
})

test('diffLines 只输出变化部分', () => {
  const before = '{\n  "a": 1\n}\n'
  const after = '{\n  "a": 2\n}\n'
  const lines = diffLines(before, after)
  assert.deepEqual(lines, [
    { kind: 'del', text: '  "a": 1' },
    { kind: 'add', text: '  "a": 2' }
  ])
  assert.deepEqual(diffLines(before, before), [])
})

test('值变化后产生新备份并可定位到备份目录', async () => {
  const root = await sandbox()
  const configPath = join(root, 'settings.json')
  await writeFile(configPath, '{\n  "env": {}\n}\n')

  const first = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: VALUES,
    targets: [fakeTarget(configPath)]
  })
  const second = await applyTargets({
    userDataDir: join(root, 'userdata'),
    targetIds: ['claude-code'],
    values: { baseUrl: 'https://other.test', token: 'other-token' },
    targets: [fakeTarget(configPath)]
  })

  assert.equal(first.ok, true)
  assert.equal(second.ok, true)
  assert.notEqual(second.backupId, first.backupId)

  const layout = layoutFor(join(root, 'userdata'))
  assert.equal((await readdir(layout.backupsRoot)).length, 2)
  assert.equal((await readManifest(layout.manifestPath)).length, 2)

  await mkdir(join(root, 'unused'), { recursive: true })
  await rm(root, { recursive: true, force: true })
})
