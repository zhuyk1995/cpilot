import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { callfansModelsPath, loopSettingsPath, readAccess, writeAccess } from './access.ts'
import { readAccessWrites } from './access-writes.ts'
import { revertForUninstall } from './uninstall-plan.ts'
import { readManifest } from './manifest.ts'
import { layoutFor } from './paths.ts'

/**
 * 影子 HOME：access.ts 里的路径是调用时算的（homedir()），
 * 所以改环境变量就能把落点挪到临时目录。改完先断言，断言不过直接失败，
 * 绝不在真实 ~ 下写任何东西（风险 R2）。
 */
async function shadowHome(): Promise<{ root: string; restore: () => void }> {
  const root = await mkdtemp(join(tmpdir(), 'onekit-access-'))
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

test('Loop：写进当前模型引用的 provider，回读尾号一致', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const path = loopSettingsPath()
    await mkdir(dirname(path), { recursive: true })
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        providers: {
          loop: {
            name: 'Loop 官方',
            baseUrl: 'https://api.callfansai.com/v1',
            apiKey: '',
            builtin: 'loop'
          }
        },
        models: { chat: { provider: 'loop', model: 'claude-sonnet-5-5' } }
      })
    )

    const result = await writeAccess(
      { targetId: 'loop', baseUrl: 'https://gw.example', token: 'sk-loop-write-test' },
      { userDataDir }
    )
    assert.equal(result.ok, true)

    const saved = JSON.parse(await readFile(path, 'utf8')) as {
      providers: Record<string, { apiKey: string; baseUrl: string }>
    }
    assert.equal(saved.providers.loop.apiKey, 'sk-loop-write-test')
    assert.equal(saved.providers.loop.baseUrl, 'https://gw.example/v1')

    const state = await readAccess('loop')
    assert.equal(state.configured, true)
    assert.equal(state.tokenTail, 'test')
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('CallFans Lite：没有模型时按设置里的默认模型新建条目', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const path = callfansModelsPath()

    const result = await writeAccess(
      {
        targetId: 'callfans-lite',
        baseUrl: 'https://api.callfansai.com',
        token: 'sk-lite-write-test',
        model: 'claude-sonnet-5-5'
      },
      { userDataDir }
    )
    assert.equal(result.ok, true)

    const saved = JSON.parse(await readFile(path, 'utf8')) as {
      activeId: string
      models: Array<{ id: string; apiKey: string; baseUrl: string; model: string }>
    }
    assert.equal(saved.models.length, 1)
    assert.equal(saved.models[0].apiKey, 'sk-lite-write-test')
    assert.equal(saved.models[0].baseUrl, 'https://api.callfansai.com/v1')
    assert.equal(saved.models[0].model, 'claude-sonnet-5-5')
    assert.equal(saved.activeId, saved.models[0].id)

    const state = await readAccess('callfans-lite')
    assert.equal(state.configured, true)
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('CallFans Lite：既没有模型也没有默认模型时明确报缺设置', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    const result = await writeAccess(
      { targetId: 'callfans-lite', baseUrl: 'https://api.callfansai.com', token: 'sk-lite-write-test' },
      { userDataDir }
    )
    assert.equal(result.ok, false)
    assert.equal(result.code, 'missing_settings')
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})

test('写入时间只在配置真的变了时记录：幂等重写不刷新时间', async () => {
  const shadow = await shadowHome()
  try {
    const userDataDir = join(shadow.root, 'userdata')
    await writeAccess(VALUES, { userDataDir })
    const first = readAccessWrites(userDataDir)['claude-code']
    assert.ok(first, '首次写入要记时间')

    // 同一份内容再写一次：磁盘没变，时间不能前移，否则已在运行的实例会被误提示重启
    const again = await writeAccess(VALUES, { userDataDir })
    assert.equal(again.ok, true)
    assert.equal(again.changed, false)
    assert.equal(readAccessWrites(userDataDir)['claude-code'], first)

    const changed = await writeAccess({ ...VALUES, baseUrl: 'https://gw2.example' }, { userDataDir })
    assert.equal(changed.changed, true)
    assert.notEqual(readAccessWrites(userDataDir)['claude-code'], first)
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
})
