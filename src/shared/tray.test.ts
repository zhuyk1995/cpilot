import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTrayMenu, statsLabel, tooltipFor, type TrayMenuState } from './tray.ts'

const base: TrayMenuState = { stats: null, apps: [], updateVersion: '' }

test('第一行是今日用量，没数据时给中性占位而不是错误', () => {
  assert.equal(statsLabel(null), '今日用量 —')
  assert.equal(statsLabel({ requests: 12, cost: 3.42 }), '今日 12 次 · 3.42 积分')
  // 千分位与整数不留小数，和界面上 formatCredits 的口径一致
  assert.equal(statsLabel({ requests: 866, cost: 73.89 }), '今日 866 次 · 73.89 积分')
  assert.equal(statsLabel({ requests: 3, cost: 1200 }), '今日 3 次 · 1,200 积分')
})

test('没有已接入应用时给一句说明，不出现空段落', () => {
  const menu = buildTrayMenu(base)

  assert.deepEqual(menu[0], { kind: 'stats', label: '今日用量 —' })
  assert.deepEqual(
    menu.filter((entry) => entry.kind === 'header'),
    [{ kind: 'header', label: '暂无已接入的应用' }]
  )
  assert.equal(menu.some((entry) => entry.kind === 'app'), false)
})

test('已接入应用按顺序列出，条目带 appId 供点击启动', () => {
  const menu = buildTrayMenu({
    ...base,
    stats: { requests: 5, cost: 1 },
    apps: [
      { id: 'claude', label: 'Claude' },
      { id: 'chatgpt', label: 'ChatGPT' }
    ]
  })

  assert.deepEqual(menu[1], { kind: 'separator' })
  assert.deepEqual(menu[2], { kind: 'header', label: '已接入应用' })
  assert.deepEqual(menu[3], { kind: 'app', label: 'Claude', appId: 'claude' })
  assert.deepEqual(menu[4], { kind: 'app', label: 'ChatGPT', appId: 'chatgpt' })
})

test('有更新时插入「更新至 版本」，且排在常用动作之前', () => {
  const menu = buildTrayMenu({ ...base, updateVersion: '0.1.5' })

  const updateIndex = menu.findIndex((entry) => entry.kind === 'update')
  const showIndex = menu.findIndex(
    (entry) => entry.kind === 'action' && entry.action === 'show'
  )
  assert.ok(updateIndex > 0)
  assert.equal((menu[updateIndex] as { label: string }).label, '更新至 0.1.5')
  assert.ok(updateIndex < showIndex)
})

test('固定动作始终存在且顺序稳定', () => {
  const actions = buildTrayMenu(base)
    .filter((entry): entry is Extract<ReturnType<typeof buildTrayMenu>[number], { kind: 'action' }> =>
      entry.kind === 'action'
    )
    .map((entry) => entry.action)

  assert.deepEqual(actions, ['show', 'check', 'quit'])
})

test('悬停提示按需拼接，不出现 undefined', () => {
  assert.equal(tooltipFor(base), 'CPilot')
  assert.equal(tooltipFor({ ...base, stats: { requests: 7, cost: 2 } }), 'CPilot · 今日 7 次')
  assert.equal(tooltipFor({ ...base, updateVersion: '0.1.5' }), 'CPilot · 可更新至 0.1.5')
  assert.equal(
    tooltipFor({ stats: { requests: 7, cost: 2 }, apps: [], updateVersion: '0.1.5' }),
    'CPilot · 可更新至 0.1.5 · 今日 7 次'
  )
})
