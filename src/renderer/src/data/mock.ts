import type { DashboardData } from '@shared/api'
import type {
  Account,
  AppId,
  AppInfo,
  CostPoint,
  ModelCost,
  RequestRecord,
  AppFilter
} from '../types'

/**
 * 仅浏览器预览用的兜底数据。
 *
 * 注意：应用安装状态、版本、接入配置、安装进度都已改为真实探测/真实写入，
 * 这里只保留「没有主进程桥接时」概览页的账务占位与账号快照。
 */

export const account: Account = {
  name: '演示账号',
  email: 'demo@onekit.app',
  plan: 'Onekit'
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
  { id: 'claude-code', name: 'Claude Code', version: '2.1.328', ready: true },
  { id: 'deepseek', name: 'DeepSeek', version: '', ready: false },
  { id: 'loop', name: 'Loop', version: '', ready: false },
  { id: 'aigc-studio', name: 'AIGC Studio', version: '', ready: false }
]

/**
 * 概览页展示的桌面应用卡：与侧边栏保持同一份清单与顺序。
 *
 * 这张表只负责「有哪些卡、按什么顺序」，状态一律来自真实探测（`localApps`），
 * 这里的 version / ready 只在浏览器预览时兜底。
 *
 * 早先这里 filter 掉了 claude 与 loop（照早期参考稿做的），后果是：
 * 装了 Loop、侧边栏也有绿点，概览却一张卡都没有；六张卡也会排成 3+1，
 * 右边空一大块。现在去掉过滤，六张卡正好两行三列。
 */
export const dashboardApps: AppInfo[] = apps

/** 预览用的 30 天曲线：工作日高、周末低，总和归一到月消耗（否则图上会出现一根假的尖峰） */
const DAY_SHAPE = Array.from({ length: 30 }, (_, index) => {
  const wave = 0.62 + 0.3 * Math.sin((index / 29) * Math.PI * 1.7)
  const weekendDip = index % 7 === 5 || index % 7 === 6 ? 0.55 : 1
  return wave * weekendDip
})
const DAY_SHAPE_SUM = DAY_SHAPE.reduce((sum, value) => sum + value, 0)
const DAYS = DAY_SHAPE.map((value) => (value / DAY_SHAPE_SUM) * 1173.88)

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

/** 仅用于浏览器预览（无主进程桥接）；真实数据走 api:dashboard */
export function getMockOverview(filter: string): DashboardData {
  // 真实筛选项来自接口的 groupBy=app；预览态只认这三个已知应用，其余按「全部」处理
  const known: AppFilter = filter !== 'all' && filter in APP_SHARE ? (filter as AppFilter) : 'all'
  const share = percentageOf(known)
  const monthCost = Number((1173.88 * share).toFixed(2))
  const todayCost = Number((73.89 * share).toFixed(2))

  return {
    balance: 3826.12,
    todayCost,
    todayRequests: Math.round(866 * share),
    todayTokens: Math.round(241_000_000 * share),
    monthCost,
    monthRequests: Math.round(11865 * share),
    monthDaysLeft: 78,
    totalCost: monthCost,
    updatedAt: new Date().toISOString(),
    models: modelsFor(known),
    costSeries: toSeries(DAYS.map((value) => Number((value * share).toFixed(2)))),
    costTotal: monthCost,
    // 与真实接口同形：预览时筛选器也只列出有消耗的应用
    sources: Object.entries(APP_SHARE).map(([value, ratio]) => ({
      value,
      label: value,
      cost: Number((1173.88 * ratio).toFixed(2))
    })),
    requests: requestsFor(known)
  }
}