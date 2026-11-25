import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDashboard, startOfDay, startOfMonth, type DashboardDeps } from './dashboard.ts'
import type { UsageQuery } from './api/usage.ts'

const NOW = new Date('2026-11-25T07:30:00Z') // 北京时间 15:30
const TZ = 'Asia/Shanghai'

function makeDeps(calls: UsageQuery[] = []): DashboardDeps {
  return {
    now: () => NOW,
    entitlements: async () => ({
      balanceMicro: 120_000_000,
      giftMicro: 0,
      purchaseMicro: 120_000_000,
      availableMicro: 3_706_200_000,
      budgetMicro: 3_700_000_000,
      safetyMarginMicro: 2_000_000,
      timezone: TZ,
      asOf: '2026-11-25T07:29:00Z'
    }),
    balance: async () => ({
      totalMicro: 0,
      giftMicro: 0,
      purchaseMicro: 0,
      grantedMicro: 0,
      consumedMicro: 1_293_800_000,
      updatedAt: '2026-11-25T07:29:00Z'
    }),
    usage: async (query) => {
      calls.push(query)
      if (query.from === startOfDay(NOW, TZ).toISOString()) {
        return {
          from: query.from ?? '',
          to: query.to ?? '',
          bucket: 'hour',
          groupBy: 'none',
          requests: 999,
          promptTokens: 200_000_000,
          completionTokens: 41_000_000,
          cachedTokens: 90_000_000,
          costMicro: 94_320_000,
          series: []
        }
      }
      if (query.groupBy === 'model') {
        return {
          from: query.from ?? '',
          to: query.to ?? '',
          bucket: 'day',
          groupBy: 'model',
          requests: 0,
          promptTokens: 0,
          completionTokens: 0,
          cachedTokens: 0,
          costMicro: 0,
          series: [
            { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', points: [{ start: '', requests: 1, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costMicro: 841_840_000 }] },
            { id: 'gpt-6-1-sol', label: 'GPT-6.1 Sol', points: [{ start: '', requests: 1, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costMicro: 170_000 }] }
          ]
        }
      }
      if (query.bucket === 'day' && query.from === startOfMonth(NOW, TZ).toISOString()) {
        return {
          from: query.from ?? '',
          to: query.to ?? '',
          bucket: 'day',
          groupBy: 'none',
          requests: 11865,
          promptTokens: 0,
          completionTokens: 0,
          cachedTokens: 0,
          costMicro: 1_293_800_000,
          series: []
        }
      }
      return {
        from: query.from ?? '',
        to: query.to ?? '',
        bucket: 'day',
        groupBy: 'none',
        requests: 11865,
        promptTokens: 0,
        completionTokens: 0,
        cachedTokens: 0,
        costMicro: 1_293_800_000,
        series: [
          {
            id: 'all',
            label: 'all',
            points: [
              { start: '2026-11-23T00:00:00Z', requests: 10, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costMicro: 12_000_000 },
              { start: '2026-11-24T00:00:00Z', requests: 12, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costMicro: 8_000_000 }
            ]
          }
        ]
      }
    },
    logs: async () => ({
      total: 128,
      items: [
        {
          requestId: 'req_1',
          occurredAt: '2026-11-25T07:00:00Z',
          model: 'claude-opus-5-5',
          promptTokens: 1200,
          completionTokens: 300,
          cachedTokens: 800,
          costMicro: 482_100,
          status: 'success',
          sourceApp: 'cpilot'
        }
      ]
    })
  }
}

test('今日/本月按 Asia/Shanghai 自然日切分', () => {
  // 2026-11-25 15:30 +08 → 当天 00:00 +08 = 2026-11-24T16:00Z
  assert.equal(startOfDay(NOW, TZ).toISOString(), '2026-11-24T16:00:00.000Z')
  // 本月 1 日 00:00 +08 = 2026-10-31T16:00Z
  assert.equal(startOfMonth(NOW, TZ).toISOString(), '2026-10-31T16:00:00.000Z')
})

test('组装金额、Token 与可用天数', async () => {
  const data = await buildDashboard(makeDeps())

  assert.equal(data.balance, 3706.2)
  assert.equal(data.todayCost, 94.32)
  assert.equal(data.todayRequests, 999)
  // cached 不重复计入
  assert.equal(data.todayTokens, 241_000_000)
  assert.equal(data.monthCost, 1293.8)
  assert.equal(data.totalCost, 1293.8)
  // 25 天 → 日均 51.752 → 3706.2 / 51.752 ≈ 71.6 → 71
  assert.equal(data.monthDaysLeft, 71)
})

test('模型分布按金额降序并过滤 0', async () => {
  const data = await buildDashboard(makeDeps())

  assert.equal(data.models[0].name, 'Claude Opus 5.5')
  assert.equal(data.models[0].amount, 841.84)
  assert.equal(data.models[1].amount, 0.17)
})

test('趋势点映射为积分并保住顺序', async () => {
  const data = await buildDashboard(makeDeps())

  assert.deepEqual(data.costSeries, [
    { day: 1, amount: 12 },
    { day: 2, amount: 8 }
  ])
  assert.equal(data.costTotal, 1293.8)
})

test('请求明细映射到表格字段', async () => {
  const data = await buildDashboard(makeDeps())

  assert.equal(data.requests.length, 1)
  assert.deepEqual(data.requests[0], {
    id: 'req_1',
    time: '2026-11-25T07:00:00Z',
    model: 'claude-opus-5-5',
    input: 1200,
    output: 300,
    cache: 800,
    cost: 0.4821
  })
})

test('sourceApp 透传到所有 usage 与 logs 查询', async () => {
  const calls: UsageQuery[] = []
  await buildDashboard(makeDeps(calls), { sourceApp: 'cpilot' })

  assert.equal(calls.length, 4)
  for (const call of calls) assert.equal(call.sourceApp, 'cpilot')
})
