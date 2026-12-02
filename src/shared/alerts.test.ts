import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALERT_THRESHOLDS,
  dayKey,
  evaluateAlert,
  markNotified,
  runAlertCheck,
  shouldNotify,
  type AlertLog
} from './alerts.ts'

const OK = { balance: 800, monthCost: 200, monthDaysLeft: 40 }

test('余额健康时不出提醒', () => {
  assert.equal(evaluateAlert(OK), null)
})

test('余额低于阈值触底，标题带阈值', () => {
  const alert = evaluateAlert({ balance: 12.4, monthCost: 300, monthDaysLeft: 2 })
  assert.equal(alert?.kind, 'low-balance')
  assert.match(alert?.title ?? '', /50/)
  assert.match(alert?.body ?? '', /12\.4/)
  assert.match(alert?.body ?? '', /2 天/)
})

test('余额够但撑不到 3 天，也算余额不足', () => {
  const alert = evaluateAlert({ balance: 120, monthCost: 400, monthDaysLeft: 2 })
  assert.equal(alert?.kind, 'low-balance')
  assert.equal(alert?.title, '余额预计不足 3 天')
})

test('没有消耗时 monthDaysLeft=0 不能误判成「没天数了」', () => {
  // 本月还没花钱，余额充足：不该提醒
  assert.equal(evaluateAlert({ balance: 600, monthCost: 0, monthDaysLeft: 0 }), null)
  // 余额本身就低，仍然要提醒
  assert.equal(evaluateAlert({ balance: 10, monthCost: 0, monthDaysLeft: 0 })?.kind, 'low-balance')
})

test('本月额度用掉 80% 触发预算提醒，且不与余额提醒重复', () => {
  // 月初额度 = 900 + 100 = 1000，已用 850 → 85%
  const alert = evaluateAlert({ balance: 150, monthCost: 850, monthDaysLeft: 9 })
  assert.equal(alert?.kind, 'budget')
  assert.match(alert?.title ?? '', /85%/)

  // 边界：刚好 80% 触发，79% 不触发
  assert.equal(evaluateAlert({ balance: 200, monthCost: 800, monthDaysLeft: 9 })?.kind, 'budget')
  assert.equal(evaluateAlert({ balance: 210, monthCost: 790, monthDaysLeft: 9 }), null)
})

test('余额过低时优先报余额，不报预算', () => {
  const alert = evaluateAlert({ balance: 20, monthCost: 980, monthDaysLeft: 1 })
  assert.equal(alert?.kind, 'low-balance')
})

test('异常数据不打扰', () => {
  assert.equal(evaluateAlert({ balance: Number.NaN, monthCost: 1, monthDaysLeft: 1 }), null)
  assert.equal(evaluateAlert({ balance: -1, monthCost: 1, monthDaysLeft: 1 }), null)
})

test('同一天同一状态只提醒一次', () => {
  let log: AlertLog = {}
  assert.equal(shouldNotify('low-balance', log, '2026-12-02'), true)
  log = markNotified(log, 'low-balance', '2026-12-02')
  assert.equal(shouldNotify('low-balance', log, '2026-12-02'), false)
  // 换一天可以再提醒
  assert.equal(shouldNotify('low-balance', log, '2026-12-03'), true)
  // 另一个状态互不影响
  assert.equal(shouldNotify('budget', log, '2026-12-02'), true)
})

test('dayKey 用本机时区，格式固定 YYYY-MM-DD', () => {
  assert.equal(dayKey(new Date(2026, 11, 2, 23, 59)), '2026-12-02')
  assert.equal(dayKey(new Date(2026, 0, 9, 0, 0)), '2026-01-09')
})

function deps(overrides: Partial<Parameters<typeof runAlertCheck>[0]> = {}) {
  const written: AlertLog[] = []
  const notified: string[] = []
  const base = {
    now: () => new Date(2026, 11, 2, 10, 0),
    read: async () => ({ enabled: true, log: {} as AlertLog }),
    write: async (log: AlertLog) => {
      written.push(log)
    },
    load: async () => ({ balance: 12, monthCost: 300, monthDaysLeft: 1 }),
    notify: (alert: { kind: string }) => {
      notified.push(alert.kind)
      return true
    },
    ...overrides
  }
  return { base, written, notified }
}

test('一次检查：弹一条并写回日期', async () => {
  const { base, written, notified } = deps()
  const alert = await runAlertCheck(base)

  assert.equal(alert?.kind, 'low-balance')
  assert.deepEqual(notified, ['low-balance'])
  assert.deepEqual(written, [{ 'low-balance': '2026-12-02' }])
})

test('当天已提醒过就不再弹，也不重复写盘', async () => {
  const { base, written, notified } = deps({
    read: async () => ({ enabled: true, log: { 'low-balance': '2026-12-02' } })
  })
  const alert = await runAlertCheck(base)

  assert.equal(alert, null)
  assert.deepEqual(notified, [])
  assert.deepEqual(written, [])
})

test('关掉提醒后完全不动', async () => {
  const { base, written, notified } = deps({ read: async () => ({ enabled: false, log: {} }) })
  assert.equal(await runAlertCheck(base), null)
  assert.deepEqual(notified, [])
  assert.deepEqual(written, [])
})

test('未登录 / 取数失败时静默跳过', async () => {
  const { base, notified } = deps({ load: async () => null })
  assert.equal(await runAlertCheck(base), null)
  assert.deepEqual(notified, [])
})

test('通知不可用时不算已读，下次还会尝试', async () => {
  const { base, written, notified } = deps({ notify: () => false })
  assert.equal(await runAlertCheck(base), null)
  assert.deepEqual(notified, [])
  assert.deepEqual(written, [])
})

test('阈值可覆盖（设置里以后要改数值时不用动规则）', async () => {
  const alert = evaluateAlert(
    { balance: 120, monthCost: 100, monthDaysLeft: 8 },
    { ...ALERT_THRESHOLDS, balance: 200 }
  )
  assert.equal(alert?.kind, 'low-balance')
})
