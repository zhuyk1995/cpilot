import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ERROR_TABLE,
  errorCopy,
  errorText,
  isRetryable,
  normalizeErrorCode,
  withErrorCopy
} from './errors.ts'

test('同一个 401 不论从哪个入口来，都收敛成同一个码与同一句话', () => {
  const variants = ['401', 'http_401', 'UNAUTHORIZED', 'unauthorized', 'API_KEY_REQUIRED']
  const texts = variants.map((raw) => errorText(raw))
  const codes = variants.map((raw) => normalizeErrorCode(raw))

  assert.deepEqual(new Set(codes), new Set(['auth_failed']))
  assert.equal(new Set(texts).size, 1)
  assert.match(texts[0], /地址/)
})

test('历史错误码全部有归宿：无法识别的落 unknown，而不是原样透出', () => {
  assert.equal(normalizeErrorCode('http_503'), 'server_error')
  assert.equal(normalizeErrorCode('VERIFY_FAILED'), 'verify_failed')
  assert.equal(normalizeErrorCode('IO_FAILED'), 'write_failed')
  assert.equal(normalizeErrorCode('no_asset'), 'update_asset_missing')
  assert.equal(normalizeErrorCode('something_we_never_saw'), 'unknown')
  assert.equal(normalizeErrorCode(undefined), 'unknown')
  assert.equal(normalizeErrorCode(''), 'unknown')
})

test('文案里不出现状态码、哈希、HTTP 这类技术词', () => {
  for (const [code, copy] of Object.entries(ERROR_TABLE)) {
    assert.doesNotMatch(copy.text, /\b(?:4|5)\d{2}\b/, `${code} 的文案含状态码`)
    assert.doesNotMatch(copy.text, /sha256|hash|HTTP|JSON|IPC/i, `${code} 的文案含技术词`)
    assert.ok(copy.text.trim().length > 0, `${code} 缺文案`)
  }
})

test('是否可重试跟着码走：改配置/充值/登录的为 false', () => {
  assert.equal(isRetryable('network'), true)
  assert.equal(isRetryable('timeout'), true)
  assert.equal(isRetryable('rate_limited'), true)
  assert.equal(isRetryable('auth_failed'), false)
  assert.equal(isRetryable('payment_required'), false)
  assert.equal(isRetryable('verify_failed'), true)
  assert.equal(errorCopy('nope').retryable, true)
})

test('withErrorCopy：只改失败结果，成功结果原样返回', () => {
  const failed = withErrorCopy({
    ok: false,
    code: 'http_401',
    message: 'HTTP 401 Unauthorized',
    detail: 'token rejected by gateway',
    models: []
  })
  assert.deepEqual(failed, {
    ok: false,
    code: 'auth_failed',
    message: errorText('auth_failed'),
    retryable: false,
    models: []
  })
  assert.equal('detail' in failed, false, '技术细节不应跨进程')

  const ok = { ok: true, message: '已启动' }
  assert.equal(withErrorCopy(ok), ok)
})

test('没有 code 的失败也给一句人话，不把 undefined 摆给用户', () => {
  const failed = withErrorCopy<Record<string, unknown>>({ ok: false, message: 'boom' })
  assert.equal(failed.code, 'unknown')
  assert.equal(failed.message, errorText('unknown'))
})

test('withErrorCopy：用户主动取消不算失败，不能套失败文案', () => {
  // 保存对话框点「取消」：ok:false 但 cancelled:true
  const cancelled = withErrorCopy({ ok: false, cancelled: true })
  assert.deepEqual(cancelled, { ok: false, cancelled: true })
  assert.equal('message' in cancelled, false, '取消不该被安上「操作没有成功」')
  assert.equal('retryable' in cancelled, false)
})
