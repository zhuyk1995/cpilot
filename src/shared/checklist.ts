/**
 * 概览顶部的「首次设置」清单：三步、全自动。
 *
 * 这里只做纯计算（输入 → 三步状态与文案），UI 与取数都在渲染层，
 * 方便单测覆盖各种中间态：没检测完、没登录、配置到一半、有不支持代配的应用。
 *
 * 参与「配置」这一步的只有：已安装 + 未被停用 + CPilot 能代写配置的应用。
 * DeepSeek / Loop 在应用内自己设置，算进清单永远不会完成，必须排除。
 */

export type ChecklistStepId = 'detect' | 'login' | 'configure'
export type ChecklistStepState = 'pending' | 'active' | 'done'

export interface ChecklistApp {
  id: string
  installed: boolean
  /** 配置里已经出现受管键 */
  connected: boolean
  /** CPilot 不代写配置（DeepSeek / Loop） */
  selfManaged?: boolean
  /** 用户主动停用的应用不参与 */
  disabled?: boolean
}

export interface ChecklistInput {
  /** 首次探测是否已返回（localApps !== null） */
  detected: boolean
  authChecked: boolean
  loggedIn: boolean
  apps: ChecklistApp[]
  /** 自动配置已经等过一轮仍未全部就绪：停止转圈，给出结论 */
  settled?: boolean
}

export interface ChecklistStep {
  id: ChecklistStepId
  title: string
  detail: string
  state: ChecklistStepState
}

export interface ChecklistView {
  steps: ChecklistStep[]
  doneCount: number
  total: number
  allDone: boolean
  managedCount: number
  readyCount: number
  /** 配置没成功时，用户可以去处理的第一个应用 */
  firstPendingAppId?: string
}

export const CHECKLIST_TOTAL = 3

export function buildChecklist(input: ChecklistInput): ChecklistView {
  const installed = input.apps.filter((app) => app.installed)
  const managed = installed.filter((app) => !app.selfManaged && !app.disabled)
  const ready = managed.filter((app) => app.connected)

  const detectDone = input.detected
  const authDone = input.authChecked
  const loginDone = authDone && input.loggedIn
  const configureDone = detectDone && loginDone && ready.length === managed.length

  const detect: ChecklistStep = {
    id: 'detect',
    title: '检测本机应用',
    state: detectDone ? 'done' : 'active',
    detail: detectDone
      ? installed.length > 0
        ? `已识别 ${installed.length} 个应用`
        : '未检测到已安装的应用，可在下方卡片安装'
      : '正在检查本机安装情况…'
  }

  const login: ChecklistStep = {
    id: 'login',
    title: '登录平台账号',
    state: loginDone ? 'done' : detectDone ? 'active' : 'pending',
    detail: loginDone ? '已登录' : detectDone ? '登录后会自动完成下面的配置' : '先完成本机检测'
  }

  let configureDetail: string
  if (configureDone) {
    configureDetail = managed.length > 0 ? `${managed.length} 个应用已就绪` : '无需配置'
  } else if (!loginDone) {
    configureDetail =
      managed.length > 0 ? `登录后自动配置 ${managed.length} 个应用` : '登录后自动完成'
  } else if (input.settled && ready.length < managed.length) {
    configureDetail = `${ready.length}/${managed.length} 个已就绪，其余可稍后在应用详情页处理`
  } else {
    configureDetail = `正在自动配置 ${ready.length}/${managed.length}`
  }

  const configure: ChecklistStep = {
    id: 'configure',
    title: '自动完成配置',
    state: configureDone ? 'done' : loginDone ? 'active' : 'pending',
    detail: configureDetail
  }

  const steps = [detect, login, configure]
  const doneCount = steps.filter((step) => step.state === 'done').length

  return {
    steps,
    doneCount,
    total: CHECKLIST_TOTAL,
    allDone: detectDone && loginDone && configureDone,
    managedCount: managed.length,
    readyCount: ready.length,
    firstPendingAppId: managed.find((app) => !app.connected)?.id
  }
}
