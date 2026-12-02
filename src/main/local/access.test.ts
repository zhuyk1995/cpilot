import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { writeAccess } from './access.ts'
import { revertForUninstall } from './uninstall-plan.ts'
import { readManifest } from './manifest.ts'
import { layoutFor } from './paths.ts'

/**
 * 影子 HOME：access.ts 里的路径是调用时算的（homedir()），
 * 所以改环境变量就能把落点挪到临时目录。改完先断言，断言不过直接失败，
 * 绝不在真实 ~ 下写任何东西（风险 R2）。
 */
async function shadowHome(): Promise<{ root: string; restore: () => void }> {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-access-'))
  const prev = { USERPROFILE: process.env['USERPROFILE'], HOME: process.env['HOME'] }

  process.env['USERPROFILE'] = root
  process.env['HOME'] = root

  if (homedir().toLowerCase() !== root.toLowerCase()) {
    process.env['USERPROFILE'] = prev.USERPROFILE
    process.env['HOME'] = prev.HOME
    throw new Error('影子 HOME 未生效，拒绝在真实目录下执行写入测试')
  }

  return {
    root,
    restore: () => {
      process.env['USERPROFILE'] = prev.USERPROFILE
      process.env['HOME'] = prev.HOME
    }
  }
}

const VALUES = { targetId: 'claude-code' as const, baseUrl: 'https://gw.example', token: 'sk-test-token' }

test('新建配置文件时登记 created，卸载才删得掉', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const result = await writeAccess(VALUES, { userDataDir })

    assert.equal(result.ok, true)
    const configPath = join(shadow.root, '.claude', 'settings.json')
    assert.equal(result.configPath, configPath)

    const entries = await readManifest(layoutFor(userDataDir).manifestPath)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].created, true)
    assert.equal(entries[0].sourcePath, configPath)
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('已有配置文件时只备份不登记 created，其它键原样保留', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const configPath = join(shadow.root, '.claude', 'settings.json')
    const before = '{\n  "model": "old",\n  "env": { "KEEP": "1" }\n}\n'

    await mkdir(dirname(configPath), { recursive: true })
    await writeFile(configPath, before)

    const result = await writeAccess({ ...VALUES, model: 'claude-sonnet-5' }, { userDataDir })
    assert.equal(result.ok, true)

    const after = JSON.parse(await readFile(configPath, 'utf8')) as {
      model: string
      env: Record<string, string>
    }
    assert.equal(after.model, 'claude-sonnet-5')
    assert.equal(after.env['KEEP'], '1')
    assert.equal(after.env['ANTHROPIC_AUTH_TOKEN'], VALUES.token)

    const entries = await readManifest(layoutFor(userDataDir).manifestPath)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].created, undefined)
    assert.equal(entries[0].sha256.length, 64)
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('同值重复写入不产生第二条 created 记录（幂等）', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    await writeAccess(VALUES, { userDataDir })
    await writeAccess(VALUES, { userDataDir })

    const entries = await readManifest(layoutFor(userDataDir).manifestPath)
    assert.equal(entries.filter((entry) => entry.created).length, 1)
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('批量接入后按清单还原：新建的配置文件被删除', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const result = await writeAccess(VALUES, { userDataDir })
    assert.equal(result.ok, true)

    const summary = await revertForUninstall(userDataDir)
    assert.deepEqual(summary.reverted, ['claude-code'])
    assert.deepEqual(summary.failed, [])
    await assert.rejects(readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8'))
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('批量接入后按清单还原：已有配置文件回到接入前', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const configPath = join(shadow.root, '.claude', 'settings.json')
    const before = '{\n  "theme": "dark"\n}\n'

    await mkdir(dirname(configPath), { recursive: true })
    await writeFile(configPath, before)

    assert.equal((await writeAccess(VALUES, { userDataDir })).ok, true)
    assert.notEqual(await readFile(configPath, 'utf8'), before)

    const summary = await revertForUninstall(userDataDir)
    assert.deepEqual(summary.reverted, ['claude-code'])
    assert.equal(await readFile(configPath, 'utf8'), before)
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})
