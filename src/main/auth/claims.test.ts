import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeIdTokenClaims, readIdTokenNonce } from './claims.ts'

function token(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `header.${body}.signature`
}

test('解码 email 与 name', () => {
  assert.deepEqual(decodeIdTokenClaims(token({ email: 'a@b.test', name: '李坤' })), {
    email: 'a@b.test',
    phone: undefined,
    name: '李坤'
  })
})

test('手机号注册的账户：phone_number 单独取，不塞进 email', () => {
  const claims = decodeIdTokenClaims(token({ phone_number: '+8618317004274', name: '雷强' }))
  assert.equal(claims.phone, '+8618317004274')
  assert.equal(claims.email, undefined)
  assert.equal(claims.name, '雷强')
})

test('字段别名与优先级', () => {
  assert.deepEqual(decodeIdTokenClaims(token({ upn: 'u@b.test', nickname: 'nick' })), {
    email: 'u@b.test',
    phone: undefined,
    name: 'nick'
  })
})

test('无 idToken / 损坏 token 返回空对象，不抛异常', () => {
  assert.deepEqual(decodeIdTokenClaims(), {})
  assert.deepEqual(decodeIdTokenClaims('garbage'), {})
  assert.deepEqual(decodeIdTokenClaims('a.@@@.c'), {})
})

test('nonce 声明按原文读出，缺失时 undefined', () => {
  assert.equal(readIdTokenNonce(token({ nonce: 'no-1', email: 'a@b.test' })), 'no-1')
  assert.equal(readIdTokenNonce(token({ email: 'a@b.test' })), undefined)
  assert.equal(readIdTokenNonce(token({ nonce: '   ' })), undefined)
  assert.equal(readIdTokenNonce('garbage'), undefined)
})
