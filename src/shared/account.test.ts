import assert from 'node:assert/strict'
import test from 'node:test'
import { formatPhoneAccount, isPhoneAccount, maskPhoneAccount } from './account.ts'

test('识别手机号：带国家码、空格、连字符都算', () => {
  assert.equal(isPhoneAccount('+8618317004274'), true)
  assert.equal(isPhoneAccount('8618317004274'), true)
  assert.equal(isPhoneAccount('18317004274'), true)
  assert.equal(isPhoneAccount('183 1700 4274'), true)
  assert.equal(isPhoneAccount('183-1700-4274'), true)
})

test('邮箱、空值、短号都不算手机号', () => {
  assert.equal(isPhoneAccount('lin.yi@onekit.app'), false)
  assert.equal(isPhoneAccount(''), false)
  assert.equal(isPhoneAccount(undefined), false)
  // 12 开头不是有效手机号段，避免把工号之类误判
  assert.equal(isPhoneAccount('12345678901'), false)
  assert.equal(isPhoneAccount('1831700427'), false)
})

test('脱敏：保留前三位与后四位', () => {
  assert.equal(maskPhoneAccount('+8618317004274'), '183****4274')
  assert.equal(maskPhoneAccount('18317004274'), '183****4274')
  // 太短就不硬脱敏，原样返回，避免切出诡异结果
  assert.equal(maskPhoneAccount('12345'), '12345')
})

test('可读格式：+86 分三段，非 11 位不动', () => {
  assert.equal(formatPhoneAccount('+8618317004274'), '+86 183 1700 4274')
  assert.equal(formatPhoneAccount('183 1700 4274'), '+86 183 1700 4274')
  assert.equal(formatPhoneAccount('010-88886666'), '010-88886666')
})
