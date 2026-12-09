import assert from 'node:assert/strict'
import test from 'node:test'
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

test('自管理应用不写入：AIGC Studio / DeepSeek / Loop 都不碰 Claude 桌面端配置', async () => {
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

    for (const targetId of ['aigc-studio', 'deepseek', 'loop'] as const) {
      const result = await writeAccess(
        { targetId, baseUrl: 'https://gw.example', token: 'sk-test-token-000000' },
        { userDataDir: join(root, 'userdata') }
      )
      assert.equal(result.ok, false, `${targetId} 不应被写入`)
      assert.equal(result.code, 'not_configurable')
      assert.equal(await readFile(entryPath, 'utf8'), ORIGINAL, `${targetId} 改动了 Claude 桌面端配置`)
    }
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(root, { recursive: true, force: true })
  }
})
