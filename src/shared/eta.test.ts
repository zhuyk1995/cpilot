import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatEta } from './eta.ts'

test('formatEta：总量未知或速度为 0 时不给结论', () => {
  assert.equal(formatEta(100, 0, 1_000_000), '')
  assert.equal(formatEta(100, 1000, 0), '')
  assert.equal(formatEta(100, 1000, Number.NaN), '')
})

test('formatEta：已下完不显示剩余', () => {
  assert.equal(formatEta(1000, 1000, 500), '')
  assert.equal(formatEta(1200, 1000, 500), '')
})

test('formatEta：一分钟内向上取整到 5 秒', () => {
  // 剩 10MB，速度 1MB/s → 10 秒
  assert.equal(formatEta(0, 10 * 1024 * 1024, 1024 * 1024), '约 10 秒')
  // 剩 1MB，速度 1MB/s → 1 秒，最少显示 5 秒（不显示「约 1 秒」）
  assert.equal(formatEta(0, 1024 * 1024, 1024 * 1024), '约 5 秒')
  // 剩 12 秒 → 取整到 15
  assert.equal(formatEta(0, 12 * 1024 * 1024, 1024 * 1024), '约 15 秒')
})

test('formatEta：超过一分钟按分钟取整', () => {
  // 剩 90 秒 → 2 分钟
  assert.equal(formatEta(0, 90 * 1024 * 1024, 1024 * 1024), '约 2 分钟')
  // 剩 55 分钟
  assert.equal(formatEta(0, 55 * 60 * 1024 * 1024, 1024 * 1024), '约 55 分钟')
})

test('formatEta：超过一小时不报精确值', () => {
  assert.equal(formatEta(0, 2 * 3600 * 1024 * 1024, 1024 * 1024), '约 1 小时以上')
  assert.equal(formatEta(0, 100 * 3600 * 1024 * 1024, 1024 * 1024), '约 1 小时以上')
})

test('formatEta：刚好 60 秒进分钟档', () => {
  assert.equal(formatEta(0, 60 * 1024 * 1024, 1024 * 1024), '约 1 分钟')
})
