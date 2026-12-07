import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateDisk, formatGB, parseSizeHint, requiredBytes } from './disk.ts'

const MB = 1024 ** 2
const GB = 1024 ** 3

test('parseSizeHint：常见写法都能解析', () => {
  assert.equal(parseSizeHint('约 138MB'), 138 * MB)
  assert.equal(parseSizeHint('约 46MB'), 46 * MB)
  assert.equal(parseSizeHint('1.9 GB'), Math.round(1.9 * GB))
  assert.equal(parseSizeHint('156 MB'), 156 * MB)
  assert.equal(parseSizeHint('512KB'), 512 * 1024)
})

test('parseSizeHint：认不出来返回 undefined（不瞎猜）', () => {
  assert.equal(parseSizeHint(undefined), undefined)
  assert.equal(parseSizeHint(''), undefined)
  assert.equal(parseSizeHint('安装包准备中'), undefined)
  assert.equal(parseSizeHint('约 --'), undefined)
})

test('parseSizeHint：全角数字也能认', () => {
  assert.equal(parseSizeHint('约 １３８MB'), 138 * MB)
})

test('requiredBytes：按 3 倍估，小包用 500MB 保底', () => {
  // 138MB × 3 = 414MB，仍低于保底 → 取 500MB
  assert.equal(requiredBytes('约 138MB'), 500 * MB)
  assert.equal(requiredBytes('约 46MB'), 500 * MB)
  // 400MB × 3 = 1.17GB，超过保底 → 按实际算
  assert.equal(requiredBytes('400 MB'), 1200 * MB)
  assert.equal(requiredBytes('2 GB'), 6 * GB)
})

test('requiredBytes：包体未知时给保底值', () => {
  assert.equal(requiredBytes(undefined), 500 * MB)
  assert.equal(requiredBytes('准备中'), 500 * MB)
})

test('evaluateDisk：空间不足要拦住', () => {
  // 400MB 包需要 1.17GB；可用 200MB 明显不够
  const result = evaluateDisk(200 * MB, '400 MB')
  assert.equal(result.ok, false)
  assert.equal(result.required, 1200 * MB)
  assert.equal(result.available, 200 * MB)
})

test('evaluateDisk：空间充足放行', () => {
  const result = evaluateDisk(20 * GB, '约 138MB')
  assert.equal(result.ok, true)
})

test('evaluateDisk：拿不到可用空间时放行（预检不能自己变成闸门）', () => {
  assert.equal(evaluateDisk(undefined, '约 138MB').ok, true)
  assert.equal(evaluateDisk(Number.NaN, '约 138MB').ok, true)
})

test('evaluateDisk：包体未知时按保底值判断并标记 estimated', () => {
  const result = evaluateDisk(300 * MB, undefined)
  assert.equal(result.ok, false)
  assert.equal(result.estimated, true)
})

test('formatGB：一位小数', () => {
  assert.equal(formatGB(20 * GB), '20.0 GB')
  assert.equal(formatGB(1.55 * GB), '1.6 GB')
})
