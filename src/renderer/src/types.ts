/** 应用归因筛选：对应 API 的 sourceApp 维度（API 没有「设备」维度） */
export type AppFilter = 'all' | 'claude' | 'chatgpt' | 'claude-code'

export type AppId =
  | 'claude'
  | 'chatgpt'
  | 'claude-code'
  | 'deepseek'
  | 'loop'
  | 'aigc-studio'

export interface Account {
  name: string
  email: string
  plan: string
}

export interface AppInfo {
  id: AppId
  name: string
  version: string
  ready: boolean
}

/** 长任务里的子任务（如 Cowork 分片下载） */
export interface InstallSubTask {
  label: string
  percent: number
  /** 「正在下载第 1/5 个 Cowork 文件: 362MB/1.90GB · 16.6MB/s · 约 2 分钟」 */
  detail: string
  note?: string
}

/** 应用的安装任务状态；active 为 true 时详情页进入「安装中」态 */
export interface InstallTask {
  active: boolean
  stage: string
  /** 总进度 0~100，与子任务进度不是同一口径 */
  progress: number
  paused?: boolean
  banner?: string
  subTask?: InstallSubTask
}

/** 接入配置：对应 GET /consumer/api-key 的元数据 + 本地默认模型 */
export interface AppAccessInfo {
  configured: boolean
  /** 主 Key 后四位，对应 API 的 hint */
  keyTail: string
  /** 写进应用配置的默认模型 */
  model: string
  platformVersion: string
}

/** 可选增强项：中文界面、插件市场等，按应用配置 */
export interface AppOption {
  id: string
  label: string
  desc: string
  on: boolean
}

export interface UsageSnapshot {
  balance: number
  todayCost: number
  todayRequests: number
  monthCost: number
  monthRequests: number
  monthDaysLeft: number
  todayTokens: string
  totalCost: number
  totalTokens: string
  totalRequests: number
  updatedAt: string
}

export interface ModelCost {
  name: string
  amount: number
}

export interface CostPoint {
  day: number
  amount: number
}

/** 最近请求明细的一行 */
export interface RequestRecord {
  id: string
  time: string
  model: string
  input: number
  output: number
  cache: number
  cost: number
}

export interface OverviewData {
  usage: UsageSnapshot
  models: ModelCost[]
  costSeries: CostPoint[]
  costTotal: number
  requests: RequestRecord[]
}