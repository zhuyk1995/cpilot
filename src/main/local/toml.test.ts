import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyManagedToml,
  applyTomlTopLevel,
  readManagedToml,
  readTomlTopLevel,
  sameOutsideSection
} from './toml.ts'

const SECTION = 'shell_environment_policy.set'
const VALUES = {
  ANTHROPIC_BASE_URL: 'https://api.example.test',
  ANTHROPIC_AUTH_TOKEN: 'sk-test-token'
}

test('段不存在时追加段头与内容', () => {
  const before = 'model = "gpt-5"\n'
  const after = applyManagedToml(before, VALUES)

  assert.ok(after.startsWith('model = "gpt-5"\n\n[' + SECTION + ']'))
  assert.ok(after.includes('ANTHROPIC_BASE_URL = "https://api.example.test"'))
  // 原有行未变
  assert.equal(after.split('\n')[0], 'model = "gpt-5"')
})

test('段存在但缺键时插入段末，注释与空行保留', () => {
  const before = [
    '[shell_environment_policy]',
    '# 保留这条注释',
    'inherit = "core"',
    '',
    `[${SECTION}]`,
    'EXISTING = "keep"',
    '',
    '[other]',
    'flag = true',
    ''
  ].join('\n')

  const after = applyManagedToml(before, VALUES)

  assert.ok(after.includes('# 保留这条注释'))
  assert.ok(after.includes('EXISTING = "keep"'))
  assert.ok(after.includes('ANTHROPIC_BASE_URL = "https://api.example.test"'))
  assert.ok(after.includes('ANTHROPIC_AUTH_TOKEN = "sk-test-token"'))
  // 新键插在目标段内，不在 [other] 之后
  assert.ok(after.indexOf('ANTHROPIC_AUTH_TOKEN') < after.indexOf('[other]'))
  assert.equal(sameOutsideSection(before, after, SECTION), true)
})

test('键已存在时只替换值，保留行内注释与缩进', () => {
  const before = [
    `[${SECTION}]`,
    '  ANTHROPIC_BASE_URL = "https://old.test"   # 旧地址',
    '\tANTHROPIC_AUTH_TOKEN = "old-token" # 旧密钥',
    ''
  ].join('\n')

  const after = applyManagedToml(before, VALUES)

  assert.ok(after.includes('  ANTHROPIC_BASE_URL = "https://api.example.test"   # 旧地址'))
  assert.ok(after.includes('\tANTHROPIC_AUTH_TOKEN = "sk-test-token" # 旧密钥'))
  assert.equal(after.includes('old.test'), false)
  assert.equal(sameOutsideSection(before, after, SECTION), true)
})

test('重复写入是幂等的', () => {
  const before = `[${SECTION}]\nANTHROPIC_BASE_URL = "https://old.test"\n`
  const once = applyManagedToml(before, VALUES)
  const twice = applyManagedToml(once, VALUES)
  assert.equal(twice, once)
})

test('只影响目标段，其他段原样保留', () => {
  const before = [
    '[other]',
    'ANTHROPIC_BASE_URL = "should-not-touch"',
    '',
    `[${SECTION}]`,
    ''
  ].join('\n')

  const after = applyManagedToml(before, { ANTHROPIC_BASE_URL: 'https://api.example.test' })

  const otherBlock = after.slice(0, after.indexOf(`[${SECTION}]`))
  assert.equal(otherBlock, '[other]\nANTHROPIC_BASE_URL = "should-not-touch"\n\n')
})

test('CRLF 换行保持不丢', () => {
  const before = `[${SECTION}]\r\nEXISTING = "keep"\r\n`
  const after = applyManagedToml(before, VALUES)

  assert.ok(after.includes('\r\n'))
  assert.equal(after.includes('\n\n'), false)
})

test('段内键序不变，新键追加在末尾', () => {
  const before = [`[${SECTION}]`, 'B_KEY = "b"', 'A_KEY = "a"', ''].join('\n')
  const after = applyManagedToml(before, { NEW_KEY: 'n' })

  const block = after.slice(after.indexOf(`[${SECTION}]`))
  assert.ok(block.indexOf('B_KEY') < block.indexOf('A_KEY'))
  assert.ok(block.indexOf('A_KEY') < block.indexOf('NEW_KEY'))
})

test('readManagedToml 读回现值，带引号的正确去引号', () => {
  const content = applyManagedToml('', VALUES)
  assert.deepEqual(readManagedToml(content, Object.keys(VALUES)), VALUES)
})

test('readManagedToml 对缺失键返回 undefined', () => {
  const content = `[${SECTION}]\nOTHER = "x"\n`
  assert.equal(readManagedToml(content, ['ANTHROPIC_BASE_URL'])['ANTHROPIC_BASE_URL'], undefined)
})

// === 顶部键（Codex 的 model） ===

test('applyTomlTopLevel 替换已有顶部键，段内内容不动', () => {
  const before = 'model = "gpt-5"\n\n[desktop]\nlocaleOverride = "zh-CN"\n'
  const after = applyTomlTopLevel(before, 'model', 'gpt-6.1-sol')

  assert.equal(after, 'model = "gpt-6.1-sol"\n\n[desktop]\nlocaleOverride = "zh-CN"\n')
  assert.equal(readTomlTopLevel(after, 'model'), 'gpt-6.1-sol')
})

test('applyTomlTopLevel 缺失时插到第一个段头之前', () => {
  const before = '[desktop]\nlocaleOverride = "zh-CN"\n'
  const after = applyTomlTopLevel(before, 'model', 'gpt-6.1-sol')

  assert.equal(after, 'model = "gpt-6.1-sol"\n[desktop]\nlocaleOverride = "zh-CN"\n')
  assert.equal(after.indexOf('model ='), 0)
})

test('applyTomlTopLevel 保留行尾注释与其他段', () => {
  const before = 'model = "gpt-5"  # 默认模型\n\n[features]\ngoals = true\n'
  const after = applyTomlTopLevel(before, 'model', 'gpt-6.1-sol')

  assert.ok(after.includes('model = "gpt-6.1-sol"  # 默认模型'))
  assert.ok(after.includes('[features]\ngoals = true'))
})
