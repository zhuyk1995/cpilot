import assert from 'node:assert/strict'
import test from 'node:test'
import { needsRestartFor, timeOf } from './restart.ts'

/**
 * 「要不要提示重启」的唯一判据。
 *
 * 这条规则曾经写成「进程在跑就提示」，于是用户重启之后仍然看到提示——
 * 用例要能抓住这一类：只要启动晚于写入，就不许再提示。
 */

test('没在跑就不提示：下次打开自然会读到新配置', () => {
  assert.equal(needsRestartFor({ running: false, runningSince: 100, lastWriteAt: 200 }), false)
  assert.equal(needsRestartFor({ running: undefined, lastWriteAt: 200 }), false)
})

test('从没写过配置：不凭「在跑」要求重启', () => {
  assert.equal(needsRestartFor({ running: true, runningSince: 100 }), false)
})

test('写入晚于启动：这次运行读不到，要重启', () => {
  assert.equal(needsRestartFor({ running: true, runningSince: 100, lastWriteAt: 200 }), true)
})

test('启动晚于写入：已经读到新配置，重启后不再提示', () => {
  assert.equal(needsRestartFor({ running: true, runningSince: 300, lastWriteAt: 200 }), false)
})

test('启动与写入同一毫秒：按已生效处理，避免无休止的提示', () => {
  assert.equal(needsRestartFor({ running: true, runningSince: 200, lastWriteAt: 200 }), false)
})

test('拿不到启动时间：保守提示，否则用户永远不知道生效没有', () => {
  assert.equal(needsRestartFor({ running: true, lastWriteAt: 200 }), true)
})

test('时间戳解析：坏值当没记过，不制造「永远提示重启」', () => {
  assert.equal(timeOf('2026-12-15T05:38:44.169Z'), Date.parse('2026-12-15T05:38:44.169Z'))
  assert.equal(timeOf(''), undefined)
  assert.equal(timeOf(undefined), undefined)
  assert.equal(timeOf('not-a-date'), undefined)
})
