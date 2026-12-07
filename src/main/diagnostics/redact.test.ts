import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertNoSecrets, redact } from './redact.ts'

test('redact：密钥保留首尾、中间打码', () => {
  const out = redact('key=sk-ant-api03-abcdefghijklmnopqrstuvwxyz')
  assert.match(out, /^key=sk-an\*\*\*\*wxyz$/)
  assert.doesNotMatch(out, /abcdefghij/)
})

test('redact：长 hex 同样打码', () => {
  const out = redact('sha=9deba48c5c61b35297e9df4db71466d2bb5c957879356545d4a125b37fcbc874')
  assert.match(out, /^sha=9deb\*\*\*\*c874$/)
})

test('redact：邮箱只留首字符与域名', () => {
  assert.equal(redact('联系 leiqiang@example.com'), '联系 l***@example.com')
})

test('redact：手机号中间四位打码，兼容 +86', () => {
  assert.equal(redact('电话 13812348000'), '电话 138****8000')
  assert.equal(redact('电话 +8613812348000'), '电话 +86138****8000')
})

test('redact：Windows 用户名路径替换为 <user>', () => {
  const out = redact('C:\\Users\\zhuyakang\\AppData\\Roaming\\CPilot\\logs')
  assert.equal(out, 'C:\\Users\\<user>\\AppData\\Roaming\\CPilot\\logs')
})

test('redact：正斜杠路径同样脱敏（JSON 里常见）', () => {
  assert.equal(
    redact('"sourcePath": "C:/Users/zhuyakang/.claude/settings.json"'),
    '"sourcePath": "C:/Users/<user>/.claude/settings.json"'
  )
})

test('redact：大小写不同的 Users 也认', () => {
  assert.equal(redact('D:\\users\\Bob\\x'), 'D:\\users\\<user>\\x')
})

test('redact：JSON 里的敏感字段名整值替换', () => {
  const out = redact('{"apiKey":"whatever-shape-1234","baseUrl":"https://api.example.com"}')
  assert.match(out, /"apiKey":"\*\*\*\*"/)
  assert.match(out, /"baseUrl":"https:\/\/api\.example\.com"/, '非敏感字段不动')
})

test('redact：普通文本不被误伤', () => {
  const text = '安装 Claude 4.23118.1 完成，耗时 32 秒，共 113150391 字节'
  assert.equal(redact(text), text)
})

test('assertNoSecrets：完整密钥与真实用户名能被识别', () => {
  assert.deepEqual(assertNoSecrets('sk-ant-api03-abcdefghijklmnopqrstuvwxyz'), ['疑似完整密钥'])
  assert.deepEqual(assertNoSecrets('C:\\Users\\zhuyakang\\x'), ['疑似真实用户名路径'])
  assert.deepEqual(assertNoSecrets('C:/Users/zhuyakang/x'), ['疑似真实用户名路径'])
  assert.deepEqual(assertNoSecrets('一切正常，无敏感信息'), [])
})

test('assertNoSecrets：已脱敏内容不应报错', () => {
  const redacted = redact(
    'sk-ant-api03-abcdefghijklmnopqrstuvwxyz C:\\Users\\zhuyakang\\x C:/Users/zhuyakang/y a@b.com'
  )
  assert.deepEqual(assertNoSecrets(redacted), [])
})
