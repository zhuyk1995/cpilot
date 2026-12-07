import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildLogPage, DEFAULT_LIMIT, mapLogItem, MAX_DAYS, MAX_LIMIT, normalizeQuery } from './request-log.ts'
import type { UsageLogPage } from './api/usage.ts'

function item(id: string, cost = 1_500_000): UsageLogPage['items'][number] {
  return {
    requestId: id,
    occurredAt: '2026-12-07T03:00:00Z',
    model: 'claude-opus-5-5-c-max',
    promptTokens: 100,
    completionTokens: 50,
    cachedTokens: 0,
    costMicro: cost,
    status: 'success',
    sourceApp: 'claude'
  }
}

test('normalizeQuery：缺省值与边界收敛', () => {
  assert.deepEqual(normalizeQuery(), { limit: DEFAULT_LIMIT, offset: 0, days: 30 })
  assert.equal(normalizeQuery({ limit: 0 }).limit, 1)
  assert.equal(normalizeQuery({ limit: 9999 }).limit, MAX_LIMIT)
  assert.equal(normalizeQuery({ offset: -5 }).offset, 0)
  assert.equal(normalizeQuery({ days: 9999 }).days, MAX_DAYS)
  assert.equal(normalizeQuery({ limit: 12.7 }).limit, 12)
})

test('normalizeQuery：空字符串筛选值不写入（否则会当成"筛空应用"）', () => {
  const query = normalizeQuery({ sourceApp: '', model: '', status: undefined })
  assert.equal('sourceApp' in query, false)
  assert.equal('model' in query, false)
  assert.equal('status' in query, false)
})

test('mapLogItem：micro 转积分并保留原字段', () => {
  const mapped = mapLogItem(item('r1', 2_340_000))
  assert.equal(mapped.cost, 2.34)
  assert.equal(mapped.model, 'claude-opus-5-5-c-max')
  assert.equal(mapped.sourceApp, 'claude')
})

test('buildLogPage：按 total 判定还有下一页', () => {
  const page = buildLogPage({ total: 57, items: [item('a'), item('b')] }, { offset: 0, limit: 2 })
  assert.equal(page.hasMore, true)
  assert.equal(page.total, 57)
})

test('buildLogPage：刚好取到最后一页时不再说"还有"', () => {
  const page = buildLogPage({ total: 4, items: [item('a'), item('b')] }, { offset: 2, limit: 2 })
  assert.equal(page.hasMore, false)
})

test('buildLogPage：接口没给 total 时用"本页是否取满"兜底', () => {
  const full = buildLogPage({ total: 0, items: [item('a'), item('b')] }, { offset: 0, limit: 2 })
  assert.equal(full.hasMore, true)
  const partial = buildLogPage({ total: 0, items: [item('a')] }, { offset: 0, limit: 2 })
  assert.equal(partial.hasMore, false)
})

test('buildLogPage：空结果', () => {
  const page = buildLogPage({ total: 0, items: [] }, { offset: 0, limit: 20 })
  assert.equal(page.hasMore, false)
  assert.equal(page.total, 0)
  assert.deepEqual(page.items, [])
})
