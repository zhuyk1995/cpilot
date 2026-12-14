/** 应用归因筛选：对应 API 的 sourceApp 维度（API 没有「设备」维度） */
export type AppFilter = 'all' | 'claude' | 'chatgpt' | 'claude-code'

export type AppId =
  | 'claude'
  | 'chatgpt'
  | 'claude-code'
  | 'deepseek'
  | 'loop'
  | 'aigc-studio'
  | 'callfans-lite'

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