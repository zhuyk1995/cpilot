import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rotatePrimaryKey, type RotateDeps } from './rotate.ts'
import { readApiKey } from './vault.ts'
import type { AutoProvisionResult } from './autoprovision.ts'

/** 测试用假加密：可逆即可，不涉及真实 safeStorage */
const cipher = {
  encrypt: (plain: string) => `enc:${plain}`,
  decrypt: (value: string) => value.replace(/^enc:/, '')
}

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-rotate-'))
  await writeFile(join(dir, 'gateway.json'), JSON.stringify({ baseUrl: 'https://api.example', model: '' }))
  return dir
}

/** 按顺序回放的假 fetch：每个元素对应一次请求 */
function fakeFetch(responses: Array<{ body: unknown; status?: number }>) {
  const calls: string[] = []
  const impl = (async (url: string, init: RequestInit) => {
    calls.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
    const next = responses.shift()
    if (!next) throw new Error(`未预期的请求：${url}`)
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { 'content-type': 'application/json' }
    })
  }) as unknown as typeof fetch
  return { impl, calls }
}

function deps(overrides: Partial<RotateDeps> & { dir: string; fetchImpl: typeof fetch }): RotateDeps {
  return {
    userDataDir: overrides.dir,
    cipher,
    client: { baseUrl: 'https://api.example', fetchImpl: overrides.fetchImpl, logger: () => {} },
    currentToken: async () => ({ ok: true, token: 'tok-1' }),
    provision: async (): Promise<AutoProvisionResult> => ({
      total: 0,
      okCount: 0,
      applied: [],
      failed: [],
      message: ''
    }),
    ...overrides
  }
}

test('rotate 直接给明文：写进 vault，并重写应用配置', async () => {
  const dir = await tempDir()
  const { impl, calls } = fakeFetch([{ body: { data: { key: 'sk-new-key-abcdefgh' } } }])
  let provisioned = false

  const result = await rotatePrimaryKey(
    deps({
      dir,
      fetchImpl: impl,
      provision: async () => {
        provisioned = true
        return {
          total: 2,
          okCount: 2,
          applied: ['Claude', 'ChatGPT'],
          failed: [],
          message: '',
          needsRestart: ['ChatGPT']
        }
      }
    })
  )

  assert.equal(result.ok, true)
  assert.equal(result.source, 'rotate')
  assert.equal(result.hint, 'efgh')
  assert.deepEqual(result.applied, ['Claude', 'ChatGPT'])
  assert.deepEqual(result.needsRestart, ['ChatGPT'])
  assert.deepEqual(calls, ['POST /api/v1/consumer/api-key/rotate'])
  // vault 里必须是新 Key
  assert.equal(await readApiKey(dir, cipher), 'sk-new-key-abcdefgh')
  assert.equal(provisioned, true, '必须先写 vault 再重写配置')
})

test('rotate 只给 hint：补一次 reveal 拿明文', async () => {
  const dir = await tempDir()
  const { impl, calls } = fakeFetch([
    { body: { hint: 'wxyz' } },
    { body: { key: 'sk-from-reveal-1234wxyz' } }
  ])

  const result = await rotatePrimaryKey(deps({ dir, fetchImpl: impl }))

  assert.equal(result.ok, true)
  assert.equal(result.source, 'reveal')
  assert.equal(result.hint, 'wxyz')
  assert.deepEqual(calls, [
    'POST /api/v1/consumer/api-key/rotate',
    'POST /api/v1/consumer/api-key/reveal'
  ])
  assert.equal(await readApiKey(dir, cipher), 'sk-from-reveal-1234wxyz')
})

test('rotate 成功但明文与 hint 都拿不到：标记 keyLost，且绝不写坏 vault', async () => {
  const dir = await tempDir()
  const { impl } = fakeFetch([
    { body: { hint: 'wxyz' } },
    { body: {} } // reveal 也没给明文
  ])

  const result = await rotatePrimaryKey(deps({ dir, fetchImpl: impl }))

  assert.equal(result.ok, false)
  assert.equal(result.keyLost, true)
  assert.equal(result.code, 'key_unavailable')
  assert.match(result.message ?? '', /旧密钥已失效/)
  // 关键：不能留下半截状态
  assert.equal(await readApiKey(dir, cipher), null)
})

test('rotate 请求失败：原密钥不受影响，什么都不写', async () => {
  const dir = await tempDir()
  const { impl, calls } = fakeFetch([{ body: { code: 'server_error' }, status: 500 }])

  const result = await rotatePrimaryKey(deps({ dir, fetchImpl: impl }))

  assert.equal(result.ok, false)
  assert.equal(result.keyLost, undefined)
  assert.equal(calls.length, 1, '失败后不应继续调 reveal')
  assert.equal(await readApiKey(dir, cipher), null)
})

test('429 给出「每分钟最多 10 次」的具体提示', async () => {
  const dir = await tempDir()
  const { impl } = fakeFetch([{ body: { code: 'rate_limited' }, status: 429 }])

  const result = await rotatePrimaryKey(deps({ dir, fetchImpl: impl }))

  assert.equal(result.ok, false)
  assert.equal(result.code, 'rate_limited')
  assert.match(result.message ?? '', /10 次/)
})

test('登录态不可用：直接返回，不发任何请求', async () => {
  const dir = await tempDir()
  const { impl, calls } = fakeFetch([])

  const result = await rotatePrimaryKey(
    deps({ dir, fetchImpl: impl, currentToken: async () => ({ ok: false, code: 'session_expired' }) })
  )

  assert.equal(result.ok, false)
  assert.equal(result.code, 'session_expired')
  assert.deepEqual(calls, [])
})

test('没有服务地址：直接返回，不发任何请求', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cpilot-rotate-'))
  await writeFile(join(dir, 'gateway.json'), JSON.stringify({ baseUrl: '', model: '' }))
  const { impl, calls } = fakeFetch([])

  const result = await rotatePrimaryKey(deps({ dir, fetchImpl: impl }))

  assert.equal(result.ok, false)
  assert.equal(result.code, 'missing_settings')
  assert.deepEqual(calls, [])
})

test('写 vault 失败：标记 keyLost（此时旧 Key 已失效）', async () => {
  const dir = await tempDir()
  const { impl } = fakeFetch([{ body: { key: 'sk-new-key-abcdefgh' } }])

  const result = await rotatePrimaryKey(
    deps({
      dir,
      fetchImpl: impl,
      // encrypt 抛错 → writeApiKey 失败，模拟磁盘满 / 密钥库不可用
      cipher: {
        encrypt: () => {
          throw new Error('safeStorage unavailable')
        },
        decrypt: () => ''
      }
    })
  )

  assert.equal(result.ok, false)
  assert.equal(result.keyLost, true)
  assert.equal(result.code, 'vault_write_failed')
  assert.match(result.message ?? '', /旧密钥已失效/)
})

test('重写配置部分失败：密钥已换成功，但要如实报告失败项', async () => {
  const dir = await tempDir()
  const { impl } = fakeFetch([{ body: { key: 'sk-new-key-abcdefgh' } }])

  const result = await rotatePrimaryKey(
    deps({
      dir,
      fetchImpl: impl,
      provision: async () => ({
        total: 2,
        okCount: 1,
        applied: ['Claude'],
        failed: [{ label: 'ChatGPT', code: 'write_failed', message: '写入应用配置失败，请检查文件权限后重试' }],
        message: '',
        needsRestart: []
      })
    })
  )

  assert.equal(result.ok, true, '密钥轮换本身成功')
  assert.deepEqual(result.applied, ['Claude'])
  assert.equal(result.failed?.[0]?.label, 'ChatGPT')
})
