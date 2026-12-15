import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { autoProvisionInstalled } from './autoprovision.ts'
import { writeApiKey } from './vault.ts'
import { writeGateway } from './gateway.ts'
import { readManifest } from './manifest.ts'
import { layoutFor } from './paths.ts'
import type { LocalAppState, LocalTargetId } from '../../shared/local.ts'

/**
 * 自动配置集成用例：读 gateway + vault → needsProvision 筛选 → 逐个写入。
 *
 * 与 access.test.ts 同一套影子 HOME：access.ts / vault 的落点在调用时算 homedir()，
 * 改 USERPROFILE / HOME 即可把 ~/.claude ~/.codex 全部挪进临时目录。
 * 改完先断言生效，不过直接失败——绝不在真实用户目录下写任何东西。
 *
 * 真实探测（detectLocal）会查 PowerShell / 注册表，既慢又依赖本机装了什么；
 * 这里用 options.report 注入假报告，其余环节（gateway / vault / writeAccess /
 * 备份 / 清单）全部走真实实现。
 */
async function shadowHome(): Promise<{ root: string; restore: () => void }> {
  const root = await mkdtemp(join(tmpdir(), 'onekit-autoprovision-'))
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

/** 可逆假加密，与 rotate.test.ts 同款，不涉及真实 safeStorage */
const cipher = {
  encrypt: (plain: string) => `enc:${plain}`,
  decrypt: (value: string) => value.replace(/^enc:/, '')
}

const KEY = 'sk-autoprovision-integration-key'

/** 假探测报告：只有指定应用「已安装」；connectedIds 模拟已接入（第二次跑之前会重新探测） */
function fakeReport(
  ids: readonly LocalTargetId[],
  running: Array<string> = [],
  connectedIds: Array<'claude-code' | 'chatgpt'> = []
) {
  const all: readonly LocalTargetId[] = [
    'claude',
    'chatgpt',
    'claude-code',
    'deepseek',
    'loop',
    'aigc-studio'
  ]
  const apps: LocalAppState[] = all.map((id) => {
    const installed = ids.includes(id)
    const connected = (connectedIds as readonly string[]).includes(id)
    return {
      id,
      label: id,
      installed,
      configExists: connected,
      connected,
      ...(installed && running.includes(id) ? { running: true } : {})
    }
  })
  return {
    platform: process.platform,
    scannedAt: new Date().toISOString(),
    durationMs: 0,
    apps
  }
}

type Env = { shadow: { root: string; restore: () => void }; userDataDir: string }

async function withShadow(run: (env: Env) => Promise<void>): Promise<void> {
  const shadow = await shadowHome()
  try {
    // writeFileAtomic 要在 userDataDir 里落临时文件，必须先建目录
    await mkdir(join(shadow.root, 'userdata'), { recursive: true })
    await run({ shadow, userDataDir: join(shadow.root, 'userdata') })
  } finally {
    shadow.restore()
    await rm(shadow.root, { recursive: true, force: true })
  }
}

test('空环境：gateway.json 显式存空地址时返回 no-base-url，不抛错', async () => {
  await withShadow(async ({ userDataDir }) => {
    // 新装环境没有 gateway.json 时会回落 DEFAULT_GATEWAY_URL，地址非空；
    // no-base-url 只发生在用户（或旧版本）显式存过空地址的场景
    await writeGateway(userDataDir, { baseUrl: '' })

    const result = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code', 'chatgpt'])
    })
    assert.equal(result.skipped, 'no-base-url')
    assert.equal(result.total, 0)
    assert.equal(result.message, '')
  })
})

test('无密钥：gateway 有地址但 vault 为空时返回 no-key，不写任何配置', async () => {
  await withShadow(async ({ shadow, userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })

    const result = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code', 'chatgpt'])
    })
    assert.equal(result.skipped, 'no-key')

    await assert.rejects(readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8'))
    await assert.rejects(readFile(join(shadow.root, '.codex', 'config.toml'), 'utf8'))
  })
})

test('应用都没装或全部已接入：nothing-to-do，不产生配置与备份', async () => {
  await withShadow(async ({ shadow, userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })
    await writeApiKey(userDataDir, cipher, KEY)

    const result = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport([])
    })
    assert.equal(result.skipped, 'nothing-to-do')

    await assert.rejects(readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8'))
    const entries = await readManifest(layoutFor(userDataDir).manifestPath)
    assert.equal(entries.length, 0)
  })
})

test('完整链路：两个待配应用写入成功，manifest 登记 created；已接入的不动', async () => {
  await withShadow(async ({ shadow, userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example', model: 'claude-sonnet-5' })
    await writeApiKey(userDataDir, cipher, KEY)

    const result = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code', 'chatgpt'])
    })

    assert.equal(result.skipped, undefined)
    assert.equal(result.total, 2)
    assert.equal(result.okCount, 2)
    assert.deepEqual(result.failed, [])

    const claudeSettings = JSON.parse(
      await readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8')
    ) as { env: Record<string, string>; model: string }
    assert.equal(claudeSettings.env['ANTHROPIC_BASE_URL'], 'https://gw.example')
    assert.equal(claudeSettings.env['ANTHROPIC_AUTH_TOKEN'], KEY)
    assert.equal(claudeSettings.model, 'claude-sonnet-5')

    const codex = await readFile(join(shadow.root, '.codex', 'config.toml'), 'utf8')
    assert.match(codex, /base_url = "https:\/\/gw\.example"/)
    assert.match(codex, /OPENAI_API_KEY = "sk-autoprovision-integration-key"/)
    assert.match(codex, /^model = "claude-sonnet-5"/m)

    const entries = await readManifest(layoutFor(userDataDir).manifestPath)
    assert.equal(entries.length, 2)
    assert.deepEqual(
      entries.map((entry) => entry.created).filter(Boolean).length,
      2,
      '两个文件都是新建的，必须登记 created，卸载才删得掉'
    )
  })
})

test('幂等：跑两遍第二遍 nothing-to-do，已接入的配置不被重写', async () => {
  await withShadow(async ({ shadow, userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })
    await writeApiKey(userDataDir, cipher, KEY)

    // 第一遍：未接入（真实探测时 connected=false）
    const first = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code'])
    })
    assert.equal(first.okCount, 1)
    const before = await readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8')

    // 第二遍：真实流程会先重新探测，此时读到的就是已接入
    const second = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code'], [], ['claude-code'])
    })
    assert.equal(second.skipped, 'nothing-to-do')
    assert.equal(await readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8'), before)
  })
})

test('only 限定单应用：装了两个也只写指定的那个', async () => {
  await withShadow(async ({ shadow, userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })
    await writeApiKey(userDataDir, cipher, KEY)

    const result = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code', 'chatgpt']),
      only: 'chatgpt'
    })

    assert.equal(result.total, 1)
    assert.equal(result.okCount, 1)
    await assert.rejects(readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8'))

    const codex = await readFile(join(shadow.root, '.codex', 'config.toml'), 'utf8')
    assert.match(codex, /base_url = "https:\/\/gw\.example"/)
  })
})

test('运行中的应用进 needsRestart；AIGC Studio 永不代写', async () => {
  await withShadow(async ({ userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })
    await writeApiKey(userDataDir, cipher, KEY)

    // aigc-studio 装了也不该出现在 total 里（SELF_MANAGED_TARGETS 过滤）
    // DeepSeek 已改为可写入（另见 self-managed.test.ts），这里只保留 aigc-studio
    const result = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code', 'aigc-studio'], ['claude-code'])
    })

    assert.equal(result.total, 1)
    assert.deepEqual(result.applied, ['claude-code'])
    assert.deepEqual(result.needsRestart, ['claude-code'])
  })
})

test('配置本来就没变：不把运行中的应用算进 needsRestart', async () => {
  await withShadow(async ({ userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })
    await writeApiKey(userDataDir, cipher, KEY)
    // 第一次写入：确实改了配置，运行中 → 要重启
    const first = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code'], ['claude-code'])
    })
    assert.deepEqual(first.needsRestart, ['claude-code'])

    // 第二次同样的值：磁盘内容没变，再要求重启就是让用户白重启一次
    const again = await autoProvisionInstalled(userDataDir, cipher, {
      report: fakeReport(['claude-code'], ['claude-code'])
    })
    assert.equal(again.okCount, 1)
    assert.deepEqual(again.unchanged, ['claude-code'])
    assert.equal(again.needsRestart, undefined)
    assert.match(again.message, /本来就是最新/)
  })
})

test('force：已接入的应用也重写（「应用生效」路径）', async () => {
  await withShadow(async ({ shadow, userDataDir }) => {
    await writeGateway(userDataDir, { baseUrl: 'https://gw.example' })
    await writeApiKey(userDataDir, cipher, KEY)
    const report = fakeReport(['claude-code'])

    await autoProvisionInstalled(userDataDir, cipher, { report })

    await writeGateway(userDataDir, { baseUrl: 'https://gw-new.example' })
    const forced = await autoProvisionInstalled(userDataDir, cipher, { report, force: true })

    assert.equal(forced.okCount, 1)
    const settings = JSON.parse(
      await readFile(join(shadow.root, '.claude', 'settings.json'), 'utf8')
    ) as { env: Record<string, string> }
    assert.equal(settings.env['ANTHROPIC_BASE_URL'], 'https://gw-new.example')
  })
})
