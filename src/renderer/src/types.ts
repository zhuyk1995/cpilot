export type Scope = 'device' | 'account'

export interface Account {
  name: string
  email: string
  plan: string
}

export interface AppInfo {
  id: 'claude' | 'chatgpt' | 'claude-code'
  name: string
  version: string
  ready: boolean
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

export interface OverviewData {
  usage: UsageSnapshot
  models: ModelCost[]
  costSeries: CostPoint[]
  costTotal: number
}