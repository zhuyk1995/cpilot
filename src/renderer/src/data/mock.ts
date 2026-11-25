import type {
  Account,
  AppAccessInfo,
  AppId,
  AppInfo,
  AppOption,
  CostPoint,
  InstallTask,
  ModelCost,
  OverviewData,
  RequestRecord,
  AppFilter
} from '../types'
import { BRAND } from '../brand'

/**
 * 一期静态 UI 的唯一数据出口。
 * 二期后端就绪后，将本模块替换为异步 API client（保持返回结构一致），页面无需改动。
 */

export const account: Account = {
  name: '李坤',
  email: 'kun.li@calfansai.com',
  plan: 'CLAUDE-GPT'
}

/** 本机设备标识：首次启动生成、持久化、不可变；密钥名取其前 6 位 */
export const device = {
  id: '4cf0b2da-2c00-4036-8308-a702c60720b5',
  name: 'DESKTOP-BKSPKHM'
}

/** 诊断上传记录（对应「隐私与数据」区块） */
export const diagnostics = {
  lastUploadedAt: '今天 15:13',
  lastUploadKind: '手动上传',
  lastUploadId: '20261125-116AEB'
}

/** 版本信息：current 为本机版本，latest 为平台最新版本 */
export const release = {
  current: '0.1.0',
  latest: '0.1.4'
}

export const apps: AppInfo[] = [
  { id: 'claude', name: 'Claude', version: '1.4.2', ready: true },
  { id: 'chatgpt', name: 'ChatGPT', version: '26.1007.2', ready: true },
  { id: 'claude-code', name: 'Claude Code', version: '2.1.328', ready: true }
]

/** 概览页展示的桌面应用卡（与参考界面一致：Claude 通过侧边栏进入，不在概览展示） */
export const dashboardApps: AppInfo[] = apps.filter((app) => app.id !== 'claude')

/** 密钥命名规则：CPilot · <应用> · <设备名> · <设备指纹前 6 位> */
function keyName(appLabel: string): string {
  return `${BRAND.product} · ${appLabel} · ${device.name} · ${device.id.slice(0, 6)}`
}

export const appAccess: Record<AppId, AppAccessInfo> = {
  claude: {
    configured: true,
    group: 'Claude-1',
    multiplier: 1,
    keyName: keyName('Claude'),
    keyTail: '6bc1',
    model: 'Claude Opus 5.5',
    platformVersion: '4.23118.1'
  },
  chatgpt: {
    configured: true,
    group: 'GPT',
    multiplier: 1,
    keyName: keyName('ChatGPT'),
    keyTail: '1b1e',
    model: 'GPT-6.1 Sol',
    platformVersion: '26.1007.2314'
  },
  'claude-code': {
    configured: true,
    group: 'Claude-1',
    multiplier: 1,
    keyName: keyName('Claude Code'),
    keyTail: 'b421',
    model: 'Claude Opus 5.5',
    platformVersion: '2.1.328'
  }
}

/** 可选项按应用配置，不是所有应用都有全部开关 */
export const appOptions: Record<AppId, AppOption[]> = {
  claude: [
    {
      id: 'zh-ui',
      label: '中文界面',
      desc: '通过创建指向中文界面的快捷方式实现，不修改应用本体。Claude 更新后会自动恢复。',
      on: false
    },
    {
      id: 'plugin-market',
      label: '插件市场',
      desc: '约 120 个插件 · 19MB · 1~2 分钟。开启后第一次新建会话可能多等约 1 分钟。',
      on: false
    },
    {
      id: 'plugin-market-full',
      label: '官方插件市场（完整）',
      desc: '约 300 个插件 · 65MB · 几分钟。与插件市场一并开启。',
      on: false
    }
  ],
  chatgpt: [
    {
      id: 'zh-ui',
      label: '中文界面',
      desc: '已在桌面创建「ChatGPT 中文版」快捷方式，不修改应用本体。',
      on: true
    }
  ],
  'claude-code': []
}

/** 安装任务：目前只有 Claude 处于「下载 Cowork 文件」阶段 */
export const installTasks: Partial<Record<AppId, InstallTask>> = {
  claude: {
    active: true,
    stage: '正在下载 Cowork 文件',
    progress: 51,
    banner:
      'Claude、ChatGPT、Claude Code 已安装完成，可以使用。Cowork 文件约 2GB，下载完成后会自动重新打开 Claude，在此期间可以先使用其他应用。',
    subTask: {
      label: 'Cowork 文件',
      percent: 18,
      detail: '正在下载第 1/5 个 Cowork 文件: 362MB/1.90GB · 16.6MB/s · 约 2 分钟',
      note: '需下载约 2GB，下载后自动预解压，另需约 8GB，请预留约 12GB 磁盘空间'
    }
  }
}

const DAYS = [1.2, 0.8, 1.6, 0.6, 2.4, 1.1, 0.9, 1.4, 0.7, 1.9, 1.3, 0.9, 2.1, 1.0, 0.8, 1.5, 1.2, 0.7, 1.8, 1.1, 0.9, 1.6, 1.2, 0.8, 1.4, 1138.6, 0.9, 1.1, 0.7, 1.3, 0.8]

function toSeries(values: number[]): CostPoint[] {
  return values.map((amount, index) => ({ day: index + 1, amount }))
}

const ACCOUNT_MODELS: ModelCost[] = [
  { name: 'Claude Opus 5.5', amount: 751.61 },
  { name: 'Claude Sonnet 5.5', amount: 421.99 },
  { name: 'GPT-6.1 Sol', amount: 0.17 }
]

/** 最近请求明细：12 条种子数据，device scope 按比例缩小 */
const REQUEST_SEED: Array<{
  time: string
  model: string
  input: number
  output: number
  cache: number
  cost: number
}> = [
  { time: '15:02:11', model: 'Claude Opus 5.5', input: 12480, output: 2160, cache: 38200, cost: 0.4821 },
  { time: '14:58:03', model: 'Claude Sonnet 5.5', input: 8420, output: 1740, cache: 22100, cost: 0.1268 },
  { time: '14:51:47', model: 'Claude Opus 5.5', input: 21600, output: 3620, cache: 61400, cost: 0.7934 },
  { time: '14:43:22', model: 'Claude Opus 5.5', input: 6180, output: 940, cache: 15200, cost: 0.2073 },
  { time: '14:39:15', model: 'Claude Sonnet 5.5', input: 3300, output: 720, cache: 9800, cost: 0.0514 },
  { time: '14:31:08', model: 'GPT-6.1 Sol', input: 1240, output: 380, cache: 0, cost: 0.0061 },
  { time: '14:26:44', model: 'Claude Sonnet 5.5', input: 9700, output: 2080, cache: 18600, cost: 0.1421 },
  { time: '14:18:59', model: 'Claude Opus 5.5', input: 15800, output: 2740, cache: 44700, cost: 0.5142 },
  { time: '14:11:36', model: 'claude-haiku-4-5-20251001', input: 2460, output: 610, cache: 5200, cost: 0.0179 },
  { time: '14:05:02', model: 'GPT-6.1 Sol', input: 960, output: 210, cache: 0, cost: 0.0042 },
  { time: '13:57:28', model: 'Claude Sonnet 5.5', input: 5120, output: 1140, cache: 12800, cost: 0.0786 },
  { time: '13:49:51', model: 'Claude Opus 5.5', input: 18400, output: 3080, cache: 52300, cost: 0.6489 }
]

function buildRequests(tag: string): RequestRecord[] {
  return REQUEST_SEED.map((item, index) => ({
    id: `${tag}-${index}`,
    time: item.time,
    model: item.model,
    input: item.input,
    output: item.output,
    cache: item.cache,
    cost: item.cost
  }))
}

/** 各应用的消耗占比（真实数据来自 usage?groupBy=app） */
const APP_SHARE: Record<Exclude<AppFilter, 'all'>, number> = {
  claude: 0.58,
  chatgpt: 0.35,
  'claude-code': 0.07
}

function percentageOf(filter: AppFilter): number {
  return filter === 'all' ? 1 : APP_SHARE[filter]
}

function modelsFor(filter: AppFilter): ModelCost[] {
  if (filter === 'all') return ACCOUNT_MODELS
  const keepClaude = filter === 'claude' || filter === 'claude-code'
  return ACCOUNT_MODELS.filter((model) =>
    keepClaude ? model.name.startsWith('Claude') : model.name.startsWith('GPT')
  )
}

function requestsFor(filter: AppFilter): RequestRecord[] {
  const all = buildRequests('account')
  if (filter === 'all') return all
  const keepClaude = filter === 'claude' || filter === 'claude-code'
  return all.filter((request) =>
    keepClaude ? !request.model.startsWith('GPT') : request.model.startsWith('GPT')
  )
}

export function getMockOverview(filter: AppFilter, updatedAt = '16:12'): OverviewData {
  const share = percentageOf(filter)
  const monthCost = Number((1173.88 * share).toFixed(2))
  const todayCost = Number((73.89 * share).toFixed(2))

  return {
    usage: {
      balance: 3826.12,
      todayCost,
      todayRequests: Math.round(866 * share),
      monthCost,
      monthRequests: Math.round(11865 * share),
      monthDaysLeft: 78,
      todayTokens: '2.41 亿',
      totalCost: monthCost,
      totalTokens: '33.3 亿 Token',
      totalRequests: Math.round(11865 * share),
      updatedAt
    },
    models: modelsFor(filter),
    costSeries: toSeries(DAYS.map((value) => Number((value * share).toFixed(2)))),
    costTotal: monthCost,
    requests: requestsFor(filter)
  }
}