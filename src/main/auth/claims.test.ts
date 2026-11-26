import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeIdTokenClaims } from './claims.ts'

function token(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `header.${body}.signature`
}

test('解码 email 与 name', () => {
  assert.deepEqual(decodeIdTokenClaims(token({ email: 'a@b.test', name: '李坤' })), {
    email: 'a@b.test',
    name: '李坤'
  })
})

test('字段别名与优先级', () => {
  assert.deepEqual(decodeIdTokenClaims(token({ upn: 'u@b.test', nickname: 'nick' })), {
    email: 'u@b.test',
    name: 'nick'
  })
})

test('无 idToken / 损坏 token 返回空对象，不抛异常', () => {
  assert.deepEqual(decodeIdTokenClaims(), {})
  assert.deepEqual(decodeIdTokenClaims('garbage'), {})
  assert.deepEqual(decodeIdTokenClaims('a.@@@.c'), {})
})
