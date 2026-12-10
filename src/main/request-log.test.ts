import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildLogPage,
  buildModelOptions,
  DEFAULT_LIMIT,
  mapLogItem,
  MAX_DAYS,
  MAX_LIMIT,
  normalizeQuery
} from './request-log.ts'
import type { UsageLogPage, UsageReport } from './api/usage.ts'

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

function report(series: Array<[string, string, number, number]>): UsageReport {
  return {
    from: '2026-11-10T00:00:00Z',
    to: '2026-12-10T00:00:00Z',
    bucket: 'day',
    groupBy: 'model',
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: 0,
    costMicro: 0,
    series: series.map(([id, label, costMicro, requests]) => ({
      id,
      label,
      points: [
        {
          start: '2026-12-01T00:00:00Z',
          requests,
          promptTokens: 0,
          completionTokens: 0,
          cachedTokens: 0,
          costMicro
        }
      ]
    }))
  }
}

test('buildModelOptions：按消耗降序，积分换算与概览一致', () => {
  const options = buildModelOptions(
    report([
      ['qwen3-vl-plus', 'qwen3-vl-plus', 0, 21],
      ['deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-1017', 18_940_000, 7813],
      ['claude-opus-5-5', 'claude-opus-5-5', 12_420_000, 88]
    ])
  )
  assert.deepEqual(
    options.map((option) => option.id),
    ['deepseek-v4.1-flash-1017', 'claude-opus-5-5', 'qwen3-vl-plus']
  )
  assert.equal(options[0].cost, 18.94)
  assert.equal(options[0].requests, 7813)
})

test('buildModelOptions：消耗为 0 的模型也保留（否则"我明明调过"筛不到）', () => {
  const options = buildModelOptions(report([['qwen3-vl-plus', 'qwen3-vl-plus', 0, 21]]))
  assert.equal(options.length, 1)
  assert.equal(options[0].cost, 0)
  assert.equal(options[0].requests, 21)
})

test('buildModelOptions：同消耗时按请求数降序，避免顺序随机', () => {
  const options = buildModelOptions(
    report([
      ['a-model', 'a-model', 1_000_000, 3],
      ['b-model', 'b-model', 1_000_000, 9]
    ])
  )
  assert.deepEqual(
    options.map((option) => option.id),
    ['b-model', 'a-model']
  )
})

test('buildModelOptions：id 为空时退回 label，两者都空才丢', () => {
  const options = buildModelOptions(
    report([
      ['', 'only-label', 1_000_000, 1],
      ['', '', 2_000_000, 2]
    ])
  )
  assert.deepEqual(
    options.map((option) => option.id),
    ['only-label']
  )
})
