import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildDiagnosticsBundle, type BundleInput } from './bundle.ts'
import { readZipEntries } from './zip.ts'
import type { BackupSummary, GatewaySettings, LocalReport } from '../../shared/local.ts'

/**
 * 诊断包脱敏的端到端用例。
 *
 * 这是 0.1.6 对用户承诺「密钥只留首尾、邮箱手机号打码、路径用户名替换」的唯一防线：
 * redact.ts 的单元测试只验证单条正则，而真实泄露往往发生在
 * 「另一种日志格式 / 另一种路径写法 / 异常堆栈里的值」——必须用真包验证。
 *
 * 每个用例都是：造日志 → 真跑 buildDiagnosticsBundle → 解包 → 在解包后的**全部文本**里
 * 检索明文。只断言 redact() 的返回值不算数，因为组装环节（summary/report）也会带敏感值。
 */

/** 真实用户名的各种写法：一处漏网就是隐私事故 */
const USER = 'zhuyakang'
const SECRETS = {
  anthropicKey: 'sk-ant-api03-QWERTYUIOPasdfghjklZXCVBNM1234567890abcdefghij',
  openaiKey: 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefghijklmn',
  bearer: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  email: 'leiqiang.wang@callfansai.com',
  phone: '13812348000',
  phoneWithPrefix: '+8613812348000',
  hexKey: '9deba48c5c61b35297e9df4db71466d2bb5c957879356545d4a125b37fcbc874'
}

/**
 * 覆盖各种真实日志形态：主进程 JSON 行、异常堆栈、HTTP 头、环境变量转储、
 * 以及三个平台的用户目录写法。故意把敏感值放在「行首 / 引号内 / 等号后 / 括号中」
 * 等不同位置，验证正则不只认某一种上下文。
 */
function sampleLog(): string {
  return [
    `2026-12-08T07:00:01.000Z [ipc] local:access claude-code ok`,
    `2026-12-08T07:00:02.000Z [api] reveal ok token=${SECRETS.anthropicKey}`,
    `2026-12-08T07:00:03.000Z [http] POST /v1/models 401 header="Authorization: ${SECRETS.bearer}"`,
    `2026-12-08T07:00:04.000Z [auth] profile {"email":"${SECRETS.email}","phone":"${SECRETS.phone}"}`,
    `2026-12-08T07:00:05.000Z [ipc] gateway:save C:/Users/${USER}/AppData/Roaming/CPilot/gateway.json`,
    `2026-12-08T07:00:06.000Z [ipc] gateway:save C:\\Users\\${USER}\\AppData\\Roaming\\CPilot\\gateway.json`,
    `2026-12-08T07:00:07.000Z [ipc] mac probe /Users/${USER}/.claude/settings.json`,
    `2026-12-08T07:00:08.000Z [ipc] linux probe /home/${USER}/.config/CPilot/gateway.json`,
    `2026-12-08T07:00:09.000Z [install] download sha256=${SECRETS.hexKey}`,
    `2026-12-08T07:00:10.000Z [error] Error: connect failed`,
    `    at reveal (/Users/${USER}/cpilot/out/main/index.js:120:9)`,
    `    at async autoProvision (C:\\Users\\${USER}\\cpilot\\src\\main\\local\\autoprovision.ts:63:5)`,
    `2026-12-08T07:00:11.000Z [auth] refresh refresh_token: ${SECRETS.openaiKey}`,
    `2026-12-08T07:00:12.000Z [auth] jwt ${SECRETS.jwt}`,
    `2026-12-08T07:00:13.000Z [auth] sms sent to ${SECRETS.phoneWithPrefix}`,
    `2026-12-08T07:00:14.000Z [ipc] local:restart claude ok`
  ].join('\n')
}

/** 探测报告里也带路径与密钥尾号，必须同样过脱敏 */
function sampleReport(): LocalReport {
  return {
    platform: 'win32',
    scannedAt: '2026-12-08T07:00:00.000Z',
    durationMs: 1234,
    phase: 'full',
    apps: [
      {
        id: 'claude-code',
        label: 'Claude Code',
        installed: true,
        configExists: true,
        connected: true,
        binaryPath: `C:/Users/${USER}/AppData/Local/Programs/claude/claude.exe`,
        configPath: `C:\\Users\\${USER}\\.claude\\settings.json`,
        keyFingerprint: 'abcd',
        error: `读配置失败：/Users/${USER}/.claude/settings.json 权限不足`
      }
    ]
  }
}

function sampleGateway(): GatewaySettings {
  return {
    baseUrl: 'https://api.callfansai.com',
    model: 'claude-sonnet-5',
    keyTail: 'wxyz',
    hasKey: true,
    platformBaseUrl: 'https://api.callfansai.com'
  }
}

function sampleBackups(): BackupSummary[] {
  return [
    {
      backupId: 'b1',
      targetId: 'claude-code',
      createdAt: '2026-12-08T06:00:00.000Z',
      sourcePath: `C:/Users/${USER}/.claude/settings.json`,
      created: true
    },
    {
      backupId: 'b2',
      targetId: 'chatgpt',
      createdAt: '2026-12-08T06:10:00.000Z',
      sourcePath: `/Users/${USER}/.codex/config.toml`
    }
  ]
}

async function buildWith(files: Record<string, string>, patch: Partial<BundleInput> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-bundle-'))
  const logDir = join(root, 'logs')
  await mkdir(logDir, { recursive: true })
  for (const [name, body] of Object.entries(files)) {
    await writeFile(join(logDir, name), body)
  }

  try {
    const bundle = await buildDiagnosticsBundle({
      appVersion: '0.1.6',
      platform: 'win32',
      arch: 'x64',
      deviceId: '11111111-2222-4333-8444-555555555555',
      userDataDir: root,
      logDir,
      report: sampleReport(),
      gateway: sampleGateway(),
      backups: sampleBackups(),
      note: `用户反馈：装不上（联系 ${SECRETS.email}）`,
      now: new Date('2026-12-08T07:30:00.000Z'),
      ...patch
    })
    return { bundle, entries: readZipEntries(bundle.file), root }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

/** 解包后的全部文本拼起来检索：任何一个文件漏网都算失败 */
function allText(entries: Array<{ path: string; text: string }>): string {
  return entries.map((entry) => entry.text).join('\n')
}

test('解包后检索不到密钥、邮箱、手机号与真实用户名', async () => {
  const { entries } = await buildWith({ 'app-2026-12-08.log': sampleLog() })
  const text = allText(entries)

  // 逐个明文断言：这是验收标准的第一条
  assert.ok(!text.includes(SECRETS.anthropicKey), '完整 sk-ant 密钥泄漏')
  assert.ok(!text.includes(SECRETS.openaiKey), '完整 sk-proj 密钥泄漏')
  assert.ok(!text.includes(SECRETS.jwt), '完整 JWT 泄漏')
  assert.ok(!text.includes(SECRETS.hexKey), '完整长哈希泄漏')
  assert.ok(!text.includes(SECRETS.email), '完整邮箱泄漏')
  assert.ok(!text.includes(SECRETS.phone), '完整手机号泄漏')
  assert.ok(!text.includes(SECRETS.phoneWithPrefix), '带 +86 的手机号泄漏')

  // 用户名在三种平台写法下都不能出现（<user> 占位符不算）
  assert.ok(!text.includes(USER), `真实用户名泄漏：${USER}`)
  assert.ok(text.includes('C:/Users/<user>'), 'Windows 正斜杠路径未被替换')
  assert.ok(text.includes('C:\\Users\\<user>'), 'Windows 反斜杠路径未被替换')
  assert.ok(text.includes('/Users/<user>'), 'macOS 路径未被替换')
  assert.ok(text.includes('/home/<user>'), 'Linux 路径未被替换')
})

test('脱敏后仍保留可排查的信息：错误类型、应用名、版本、时间', async () => {
  const { entries } = await buildWith({ 'app-2026-12-08.log': sampleLog() })
  const text = allText(entries)

  // 脱敏不能把日志洗成无信息——否则诊断包失去意义
  assert.match(text, /connect failed/, '异常信息应保留')
  assert.match(text, /local:access claude-code ok/, '正常日志行应保留')
  assert.match(text, /POST \/v1\/models 401/, 'HTTP 状态应保留')
  assert.match(text, /1234/, '探测耗时应保留')
  // 密钥保留首尾，供客服核对「是不是同一把」
  assert.match(text, /sk-an\*\*\*\*ghij|sk-an\*\*\*\*defghij/, '密钥首尾应保留')
})

test('自检不报错：正常构造的包 warnings 为空', async () => {
  const { bundle } = await buildWith({ 'app-2026-12-08.log': sampleLog() })
  assert.deepEqual(bundle.warnings, [], `脱敏后仍被判定有敏感信息：${bundle.warnings.join('; ')}`)
})

test('预览清单列出全部包含文件，且与实际解包一致', async () => {
  const { bundle, entries } = await buildWith({
    'app-2026-12-08.log': sampleLog(),
    'app-2026-12-07.log': 'older log\n'
  })

  assert.deepEqual(
    entries.map((entry) => entry.path).sort(),
    ['README.txt', 'logs/app-2026-12-07.log', 'logs/app-2026-12-08.log', 'report.json', 'summary.json']
  )
  assert.deepEqual(
    [...bundle.included].sort(),
    entries.map((entry) => entry.path).sort(),
    'included 清单必须与实际包内文件完全一致'
  )
})

test('日志文件超过上限时截断并写明，未超限时不写误导文案', async () => {
  const big = `${'x'.repeat(1024)}\n`.repeat(6000) // ~6MB
  const { entries } = await buildWith({ 'app-2026-12-08.log': big })
  const log = entries.find((entry) => entry.path === 'logs/app-2026-12-08.log')
  assert.ok(log, '日志应进包')
  assert.match(log.text, /\[已截断\] 原文件 \d+ 字节，只保留末尾 5MB/)

  const { entries: small } = await buildWith({ 'app-2026-12-08.log': 'short\n' })
  const smallLog = small.find((entry) => entry.path === 'logs/app-2026-12-08.log')
  assert.doesNotMatch(smallLog?.text ?? '', /已截断/, '未截断时不该出现截断说明')
})

test('没有日志目录时仍能出包，不抛错', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-bundle-empty-'))
  try {
    const bundle = await buildDiagnosticsBundle({
      appVersion: '0.1.6',
      platform: 'win32',
      arch: 'x64',
      deviceId: '11111111-2222-4333-8444-555555555555',
      userDataDir: root,
      logDir: join(root, 'not-exist'),
      report: null,
      gateway: null,
      backups: [],
      now: new Date('2026-12-08T07:30:00.000Z')
    })
    const entries = readZipEntries(bundle.file)
    assert.deepEqual(entries.map((entry) => entry.path), ['README.txt', 'summary.json', 'report.json'])
    assert.deepEqual(bundle.warnings, [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('用户手写的说明也会脱敏（note 里可能贴了邮箱或密钥）', async () => {
  const { entries } = await buildWith(
    { 'app-2026-12-08.log': 'ok\n' },
    { note: `密钥是 ${SECRETS.anthropicKey}，邮箱 ${SECRETS.email}，目录 C:/Users/${USER}/x` }
  )
  const text = allText(entries)
  assert.ok(!text.includes(SECRETS.anthropicKey), 'note 里的密钥泄漏')
  assert.ok(!text.includes(SECRETS.email), 'note 里的邮箱泄漏')
  assert.ok(!text.includes(USER), 'note 里的用户名泄漏')
})

test('设备编号与网关地址保留：排查必需，且不是敏感信息', async () => {
  const { entries } = await buildWith({ 'app-2026-12-08.log': 'ok\n' })
  const summary = JSON.parse(entries.find((entry) => entry.path === 'summary.json')?.text ?? '{}') as {
    设备编号?: string
    网关?: { baseUrl?: string; 密钥尾号?: string }
  }
  assert.equal(summary.设备编号, '11111111-2222-4333-8444-555555555555')
  assert.equal(summary.网关?.baseUrl, 'https://api.callfansai.com')
  assert.equal(summary.网关?.密钥尾号, 'wxyz', '尾号保留，用于核对是不是同一把密钥')
})
