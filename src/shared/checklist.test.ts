import assert from 'node:assert/strict'
import test from 'node:test'
import { buildChecklist, type ChecklistApp } from './checklist.ts'

const claude: ChecklistApp = { id: 'claude', installed: true, connected: false }
const chatgpt: ChecklistApp = { id: 'chatgpt', installed: true, connected: false }
const code: ChecklistApp = { id: 'claude-code', installed: true, connected: false }
const deepseek: ChecklistApp = { id: 'deepseek', installed: true, connected: false, selfManaged: true }
const missing: ChecklistApp = { id: 'loop', installed: false, connected: false }

function state(view: ReturnType<typeof buildChecklist>, id: string) {
  return view.steps.find((step) => step.id === id)?.state
}

test('刚打开：检测进行中，登录与配置都还没轮到', () => {
  const view = buildChecklist({ detected: false, authChecked: false, loggedIn: false, apps: [] })

  assert.equal(state(view, 'detect'), 'active')
  assert.equal(state(view, 'login'), 'pending')
  assert.equal(state(view, 'configure'), 'pending')
  assert.equal(view.allDone, false)
  assert.equal(view.doneCount, 0)
})

test('检测完成：显示已识别数量，登录成为唯一可点的一步', () => {
  const view = buildChecklist({
    detected: true,
    authChecked: true,
    loggedIn: false,
    apps: [claude, chatgpt, missing]
  })

  assert.equal(view.steps[0].detail, '已识别 2 个应用')
  assert.equal(state(view, 'login'), 'active')
  assert.equal(state(view, 'configure'), 'pending')
  // 未安装的 Loop 不参与配置
  assert.equal(view.managedCount, 2)
})

test('登录后配置进行中：给出 x/y 进度', () => {
  const view = buildChecklist({
    detected: true,
    authChecked: true,
    loggedIn: true,
    apps: [claude, { ...chatgpt, connected: true }, code]
  })

  assert.equal(state(view, 'login'), 'done')
  assert.equal(state(view, 'configure'), 'active')
  assert.equal(view.steps[2].detail, '正在自动配置 1/3')
  assert.equal(view.firstPendingAppId, 'claude')
})

test('全部就绪：三步完成，可以收起', () => {
  const view = buildChecklist({
    detected: true,
    authChecked: true,
    loggedIn: true,
    apps: [
      { ...claude, connected: true },
      { ...chatgpt, connected: true },
      { ...code, connected: true }
    ]
  })

  assert.equal(view.allDone, true)
  assert.equal(view.doneCount, 3)
  assert.equal(view.steps[2].detail, '3 个应用已就绪')
  assert.equal(view.firstPendingAppId, undefined)
})

test('不代配的应用（DeepSeek/Loop）与停用的应用不阻塞完成', () => {
  const view = buildChecklist({
    detected: true,
    authChecked: true,
    loggedIn: true,
    apps: [{ ...claude, connected: true }, deepseek, { ...chatgpt, disabled: true }]
  })

  assert.equal(view.managedCount, 1)
  assert.equal(view.allDone, true)
})

test('一个应用都没装：检测完成、无需配置', () => {
  const view = buildChecklist({ detected: true, authChecked: true, loggedIn: true, apps: [missing] })

  assert.equal(view.steps[0].detail, '未检测到已安装的应用，可在下方卡片安装')
  assert.equal(view.steps[2].detail, '无需配置')
  assert.equal(view.allDone, true)
})

test('等过一轮仍有应用没配好：停止转圈，给出结论与去处', () => {
  const view = buildChecklist({
    detected: true,
    authChecked: true,
    loggedIn: true,
    apps: [claude, { ...chatgpt, connected: true }],
    settled: true
  })

  assert.equal(state(view, 'configure'), 'active')
  assert.match(view.steps[2].detail, /1\/2 个已就绪/)
  assert.equal(view.firstPendingAppId, 'claude')
})

test('登录态还没确认时不算完成，避免首帧闪一下「已登录」', () => {
  const view = buildChecklist({
    detected: true,
    authChecked: false,
    loggedIn: true,
    apps: [{ ...claude, connected: true }]
  })

  assert.equal(state(view, 'login'), 'active')
  assert.equal(view.allDone, false)
})
