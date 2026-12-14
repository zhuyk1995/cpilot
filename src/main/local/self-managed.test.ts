import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** 影子 Claude 桌面端配置：接入前的内容，修复后必须逐字节不变 */
const ORIGINAL = `${JSON.stringify(
  {
    inferenceProvider: 'gateway',
    inferenceGatewayBaseUrl: 'https://original.example',
    inferenceGatewayApiKey: '__sealed__:v1:AAAA',
    toolSearchEnabled: true
  },
  null,
  2
)}\n`

test('自管理应用不写入：AIGC Studio 不碰 Claude 桌面端配置', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-self-managed-'))
  const prev = {
    USERPROFILE: process.env['USERPROFILE'],
    HOME: process.env['HOME'],
    LOCALAPPDATA: process.env['LOCALAPPDATA'],
    APPDATA: process.env['APPDATA']
  }
  process.env['USERPROFILE'] = root
  process.env['HOME'] = root
  process.env['LOCALAPPDATA'] = join(root, 'Local')
  process.env['APPDATA'] = join(root, 'Roaming')

  const libraryDir = join(root, 'Local', 'Claude-3p', 'configLibrary')
  const entryPath = join(libraryDir, 'entry-1.json')

  try {
    await mkdir(libraryDir, { recursive: true })
    await writeFile(join(libraryDir, '_meta.json'), JSON.stringify({ appliedId: 'entry-1' }))
    await writeFile(entryPath, ORIGINAL)

    // 必须在改完环境变量之后再加载：targets.ts 的路径是模块级常量
    const { writeAccess } = await import('./access.ts')

    const result = await writeAccess(
      { targetId: 'aigc-studio', baseUrl: 'https://gw.example', token: 'sk-test-token-000000' },
      { userDataDir: join(root, 'userdata') }
    )
    assert.equal(result.ok, false, 'aigc-studio 不应被写入')
    assert.equal(result.code, 'not_configurable')
    assert.equal(await readFile(entryPath, 'utf8'), ORIGINAL, 'aigc-studio 改动了 Claude 桌面端配置')
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(root, { recursive: true, force: true })
  }
})

test('DeepSeek Harness：先有 cordis.patch.yml 才写，凭据与端点一起落盘并可回读', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-deepseek-'))
  const dsh = join(root, '.dsh')
  const patchPath = join(dsh, 'cordis.patch.yml')
  const credPath = join(dsh, '.credentials.yaml')
  const token = 'sk-deepseek-abcdef123456'
  const baseUrl = 'https://api.callfansai.com'
  const prev = {
    USERPROFILE: process.env['USERPROFILE'],
    HOME: process.env['HOME'],
    DSH_HOME: process.env['DSH_HOME']
  }
  process.env['USERPROFILE'] = root
  process.env['HOME'] = root
  process.env['DSH_HOME'] = dsh

  try {
    await mkdir(dsh, { recursive: true })
    const { readAccess, writeAccess } = await import('./access.ts')
    const options = { userDataDir: join(root, 'userdata') }

    // 应用还没跑过：没有 patch，拒绝写，绝不先造出半套配置
    let result = await writeAccess({ targetId: 'deepseek', baseUrl, token }, options)
    assert.equal(result.ok, false)
    assert.equal(result.code, 'not_configurable')
    assert.equal(existsSync(credPath), false)

    // 应用跑过一次后有了 patch：写凭据 + 追加 provider 行
    await writeFile(patchPath, '- insert:\n    - id: unrelated\n')
    result = await writeAccess({ targetId: 'deepseek', baseUrl, token }, options)
    assert.equal(result.ok, true, result.detail ?? result.message ?? '')
    const cred = await readFile(credPath, 'utf8')
    assert.match(cred, /^version: 1$/m)
    assert.match(cred, /^\s{2}DEEPSEEK_API_KEY: sk-deepseek-abcdef123456$/m)
    const patch = await readFile(patchPath, 'utf8')
    assert.match(patch, /^\s*-\s*id: llm-deepseek$/m)
    assert.match(patch, /baseURL: https:\/\/api\.callfansai\.com/)
    assert.match(patch, /- id: unrelated/, '原有 patch 内容必须保留')

    const state = await readAccess('deepseek')
    assert.equal(state.configured, true)
    assert.equal(state.tokenTail, '3456')
    assert.equal(state.baseUrl, baseUrl)

    // 同值重写：幂等，不再动文件
    const before = `${cred}\u0000${patch}`
    result = await writeAccess({ targetId: 'deepseek', baseUrl, token }, options)
    assert.equal(result.ok, true)
    assert.equal(`${await readFile(credPath, 'utf8')}\u0000${await readFile(patchPath, 'utf8')}`, before)
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(root, { recursive: true, force: true })
  }
})

test('DeepSeek Harness：已有自定义 llm-deepseek 行时保持原样', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cpilot-deepseek-user-'))
  const dsh = join(root, '.dsh')
  const patchPath = join(dsh, 'cordis.patch.yml')
  const original = '- id: llm-deepseek\n  config:\n    baseURL: https://my-gateway.example\n'
  const prev = { DSH_HOME: process.env['DSH_HOME'] }
  process.env['DSH_HOME'] = dsh

  try {
    await mkdir(dsh, { recursive: true })
    await writeFile(patchPath, original)
    const { writeAccess } = await import('./access.ts')
    const result = await writeAccess(
      { targetId: 'deepseek', baseUrl: 'https://api.callfansai.com', token: 'sk-test-token-000000' },
      { userDataDir: join(root, 'userdata') }
    )
    assert.equal(result.ok, false)
    assert.equal(result.code, 'not_configurable')
    assert.equal(await readFile(patchPath, 'utf8'), original)
  } finally {
    if (prev.DSH_HOME === undefined) delete process.env['DSH_HOME']
    else process.env['DSH_HOME'] = prev.DSH_HOME
    await rm(root, { recursive: true, force: true })
  }
})
