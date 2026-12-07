import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_SERIES, OTHER_ID, pickSeries } from './chart-series.ts'

const series = (...values: number[]): number[] => values

test('pickSeries：没有可用序列时返回空', () => {
  assert.deepEqual(pickSeries([], 30), [])
  assert.deepEqual(pickSeries([{ value: '', cost: 10, series: [1, 2] }], 2), [])
  assert.deepEqual(pickSeries([{ value: 'claude', cost: 10, series: [] }], 2), [])
})

test('pickSeries：不超过上限时原样返回', () => {
  const result = pickSeries(
    [
      { value: 'claude', cost: 100, series: series(1, 2, 3) },
      { value: 'chatgpt', cost: 50, series: series(4, 5, 6) }
    ],
    3
  )
  assert.deepEqual(result, [
    { id: 'claude', points: [1, 2, 3] },
    { id: 'chatgpt', points: [4, 5, 6] }
  ])
})

test('pickSeries：恰好等于上限不产生「其他」', () => {
  const input = Array.from({ length: MAX_SERIES }, (_, i) => ({
    value: `app-${i}`,
    cost: 100 - i,
    series: series(1, 1, 1)
  }))
  const result = pickSeries(input, 3)
  assert.equal(result.length, MAX_SERIES)
  assert.equal(result.some((item) => item.id === OTHER_ID), false)
})

test('pickSeries：超过上限时折叠「其他」，且逐日求和正确', () => {
  const result = pickSeries(
    [
      { value: 'a', cost: 100, series: series(1, 0, 0) },
      { value: 'b', cost: 80, series: series(0, 2, 0) },
      { value: 'c', cost: 60, series: series(0, 0, 3) },
      { value: 'd', cost: 40, series: series(1, 1, 1) },
      { value: 'e', cost: 20, series: series(2, 2, 2) }
    ],
    3
  )
  assert.equal(result.length, MAX_SERIES + 1)
  const other = result.find((item) => item.id === OTHER_ID)
  // d + e = [3, 3, 3]
  assert.deepEqual(other?.points, [3, 3, 3])
})

test('pickSeries：应用线长度不足时补 0，不产生 NaN', () => {
  const result = pickSeries(
    [
      { value: 'a', cost: 100, series: series(1, 2, 3) },
      { value: 'b', cost: 90, series: series(1, 2, 3) },
      { value: 'c', cost: 80, series: series(1, 2, 3) },
      { value: 'd', cost: 10, series: series(5) }
    ],
    3
  )
  const other = result.find((item) => item.id === OTHER_ID)
  assert.deepEqual(other?.points, [5, 0, 0])
})

test('pickSeries：应用线过长时按 dayCount 截断', () => {
  const result = pickSeries([{ value: 'a', cost: 1, series: series(1, 2, 3, 4, 5) }], 3)
  assert.deepEqual(result[0]?.points, [1, 2, 3])
})
