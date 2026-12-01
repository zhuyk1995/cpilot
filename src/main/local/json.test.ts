import assert from 'node:assert/strict'
import test from 'node:test'
import {
  JsonConfigError,
  applyJsonString,
  applyManagedEnv,
  readJsonString,
  readManagedEnv,
  sameOutsideObject
} from './json.ts'

const VALUES = {
  ANTHROPIC_BASE_URL: 'https://api.example.test',
  ANTHROPIC_AUTH_TOKEN: 'sk-test-token'
}

test('空文件生成带 env 的模板', () => {
  const out = applyManagedEnv('', VALUES)
  assert.equal(
    out,
    [
      '{',
      '  "env": {',
      '    "ANTHROPIC_BASE_URL": "https://api.example.test",',
      '    "ANTHROPIC_AUTH_TOKEN": "sk-test-token"',
      '  }',
      '}',
      ''
    ].join('\n')
  )
  assert.deepEqual(JSON.parse(out).env, VALUES)
})

test('env 不存在时追加，原有键逐字节不变', () => {
  const withoutEnv = '{\n  "theme": "dark"\n}\n'

  const out = applyManagedEnv(withoutEnv, VALUES)

  // 插入点之前必须与原文件逐字节相同，之后只剩新增的 env 块
  const insertAt = out.indexOf('  "env": {')
  assert.ok(insertAt > 0)
  assert.equal(out.slice(0, insertAt), '{\n  "theme": "dark",\n')
  assert.equal(JSON.parse(out).theme, 'dark')
  assert.deepEqual(JSON.parse(out).env, VALUES)
})

test('env 缺少受管键时插入，保留已有非受管键', () => {
  const before = [
    '{',
    '  "env": {',
    '    "OTHER_KEY": "keep-me"',
    '  },',
    '  "theme": "dark"',
    '}',
    ''
  ].join('\n')

  const out = applyManagedEnv(before, VALUES)
  const parsed = JSON.parse(out) as { env: Record<string, string>; theme: string }

  assert.equal(parsed.env['OTHER_KEY'], 'keep-me')
  assert.equal(parsed.env['ANTHROPIC_BASE_URL'], VALUES.ANTHROPIC_BASE_URL)
  assert.equal(parsed.theme, 'dark')
  // 非受管键仍在受管键之前（顺序不变）
  assert.ok(out.indexOf('OTHER_KEY') < out.indexOf('ANTHROPIC_BASE_URL'))
  assert.equal(sameOutsideObject(before, out), true)
})

test('受管键已存在时只替换值，缩进与其余内容不变', () => {
  const before = [
    '{',
    '    "env": {',
    '        "ANTHROPIC_BASE_URL": "https://old.test",',
    '        "ANTHROPIC_AUTH_TOKEN": "old-token"',
    '    }',
    '}',
    ''
  ].join('\n')

  const out = applyManagedEnv(before, VALUES)
  assert.equal(out.includes('https://old.test'), false)
  assert.equal(out.includes('"    "env"'), false)
  assert.ok(out.includes('        "ANTHROPIC_BASE_URL": "https://api.example.test"'))
  assert.ok(out.includes('        "ANTHROPIC_AUTH_TOKEN": "sk-test-token"'))
  assert.equal(sameOutsideObject(before, out), true)
})

test('重复写入是幂等的', () => {
  const before = '{\n  "env": {\n    "ANTHROPIC_BASE_URL": "https://old.test"\n  }\n}\n'
  const once = applyManagedEnv(before, VALUES)
  const twice = applyManagedEnv(once, VALUES)
  assert.equal(twice, once)
})

test('损坏的 JSON 直接拒绝', () => {
  assert.throws(() => applyManagedEnv('{ "env": {', VALUES), JsonConfigError)
})

test('env 不是对象时拒绝覆盖', () => {
  assert.throws(() => applyManagedEnv('{\n  "env": "oops"\n}\n', VALUES), JsonConfigError)
})

test('readManagedEnv 读回受管键现值', () => {
  const content = applyManagedEnv('', VALUES)
  const current = readManagedEnv(content, Object.keys(VALUES))
  assert.deepEqual(current, VALUES)
})

test('readManagedEnv 对缺失键返回 undefined', () => {
  const current = readManagedEnv('{\n  "env": {}\n}\n', ['ANTHROPIC_BASE_URL'])
  assert.equal(current['ANTHROPIC_BASE_URL'], undefined)
})

// === 根层字符串键（model / inferenceGatewayBaseUrl） ===

test('applyJsonString 原地替换根层键值', () => {
  const before = '{\n  "model": "old",\n  "env": { "A": "1" }\n}\n'
  const after = applyJsonString(before, 'model', 'claude-opus-5-5')

  assert.equal(after, '{\n  "model": "claude-opus-5-5",\n  "env": { "A": "1" }\n}\n')
  assert.equal(readJsonString(after, 'model'), 'claude-opus-5-5')
})

test('applyJsonString 键不存在时追加到末尾，且不动其他键', () => {
  const before = '{\n  "theme": "dark"\n}\n'
  const after = applyJsonString(before, 'model', 'gpt-6.1-sol')
  const parsed = JSON.parse(after) as Record<string, unknown>

  assert.equal(parsed['theme'], 'dark')
  assert.equal(parsed['model'], 'gpt-6.1-sol')
  assert.ok(after.includes('"theme": "dark"'))
})

test('applyJsonString 空文件生成最小对象', () => {
  const after = applyJsonString('', 'model', 'x')
  assert.deepEqual(JSON.parse(after), { model: 'x' })
})

test('applyJsonString 拒绝损坏的 JSON', () => {
  assert.throws(() => applyJsonString('{ "a": ', 'model', 'x'), JsonConfigError)
})

test('readJsonString 对非字符串值返回 undefined', () => {
  assert.equal(readJsonString('{\n  "model": { "id": 1 }\n}\n', 'model'), undefined)
})
