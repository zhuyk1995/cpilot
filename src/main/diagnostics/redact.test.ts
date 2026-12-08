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

test('redact：macOS / Linux 用户目录同样替换（之前只认盘符路径）', () => {
  assert.equal(redact('/Users/zhuyakang/.claude/settings.json'), '/Users/<user>/.claude/settings.json')
  assert.equal(redact('/home/zhuyakang/.config/CPilot'), '/home/<user>/.config/CPilot')
  // 异常堆栈里的写法
  assert.equal(
    redact('    at reveal (/Users/zhuyakang/cpilot/out/main/index.js:120:9)'),
    '    at reveal (/Users/<user>/cpilot/out/main/index.js:120:9)'
  )
})

test('redact：不误伤 URL 与普通路径里的同名片段', () => {
  assert.equal(redact('https://example.com/Users/list'), 'https://example.com/Users/list')
  assert.equal(redact('see /home/page for details'), 'see /home/page for details')
})

test('redact：Bearer 令牌整体抹掉（无法保留首尾，长度不定）', () => {
  const out = redact('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123def456')
  assert.match(out, /Bearer \*\*\*\*/)
  assert.doesNotMatch(out, /eyJhbGciOiJIUzI1NiJ9/, 'JWT 本体不得残留')
  assert.doesNotMatch(out, /abc123def456/)
})

test('redact：Bearer 后面跟 JWT 时，令牌本体必须被吃掉（键值对规则不得抢跑）', () => {
  // 回归用例：键值对规则曾先把值抹成 ****，只吃掉 "Bearer" 这个词，JWT 原样留下
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dozjgNryP4J3jVmNHl0w5N'
  const out = redact(`header="Authorization: Bearer ${jwt}"`)
  assert.doesNotMatch(out, /eyJzdWIiOiIxMjM0In0/, 'JWT 载荷泄漏')
  assert.doesNotMatch(out, /dozjgNryP4J3jVmNHl0w5N/)
})

test('redact：裸 JWT 保留首尾', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dozjgNryP4J3jVmNHl0w5N'
  const out = redact(`jwt ${jwt}`)
  assert.match(out, /^jwt eyJh\*\*\*\*0w5N$/)
  assert.doesNotMatch(out, /eyJzdWIiOiIxMjM0In0/, '载荷段不得残留')
  assert.doesNotMatch(out, /dozjgNryP4J3jVmN/, '签名段不得残留')
})

test('redact：非 JSON 的键值对凭证整值替换，sk- 值保留首尾', () => {
  const out = redact(
    'ANTHROPIC_AUTH_TOKEN=sk-ant-api03-abcdefghijklmnopqrstuvwxyz\nrefresh_token: opaque-value-123456\npassword=hunter2hunter2'
  )
  assert.match(out, /ANTHROPIC_AUTH_TOKEN=sk-an\*\*\*\*wxyz/, 'sk- 值应保留首尾供核对')
  assert.match(out, /refresh_token: \*\*\*\*/, '未知格式的令牌整值抹掉')
  assert.match(out, /password=\*\*\*\*/)
  assert.doesNotMatch(out, /opaque-value-123456/)
  assert.doesNotMatch(out, /hunter2hunter2/)
})

test('assertNoSecrets：手机号与 JWT 也能识别', () => {
  assert.deepEqual(assertNoSecrets('电话 13812348000'), ['疑似完整手机号'])
  assert.deepEqual(assertNoSecrets('138****8000'), [], '打码后的手机号不算泄漏')
  assert.deepEqual(assertNoSecrets('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123def456'), ['疑似 JWT'])
  assert.deepEqual(assertNoSecrets('Authorization: Bearer abcdefghijklmnop1234'), ['疑似 Bearer 令牌'])
  assert.deepEqual(assertNoSecrets('Authorization: Bearer ****'), [])
})
