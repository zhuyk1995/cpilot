/**
 * 主进程与渲染进程共用的 API 类型。
 * 只放纯类型与纯函数，不引入 Node 或 Electron 依赖。
 */

export interface ModelInfo {
  id: string
  /** 友好名（如 gpt-image-2.5-flare → gpt-image-2.5），展示优先用它 */
  family: string
  ownedBy: string
  protocol: string
  mode: string
  /** 平台对该模型的统一折扣，null 表示按账户自身折扣 */
  discountRatio: number | null
}

export interface ModelCatalog {
  updatedAt: string
  /** 价目表原价币种，恒为 USD */
  currency: string
  creditsPerUsd: number
  models: ModelInfo[]
}

export interface ModelCatalogResult {
  ok: boolean
  catalog?: ModelCatalog
  code?: string
  message?: string
}

/** 展示名：有 family 用 family，没有就退回原始 id（未知模型不吞掉） */
export function displayModelName(id: string, catalog: ModelCatalog | null | undefined): string {
  if (!catalog) return id
  const hit = catalog.models.find((model) => model.id === id)
  return hit && hit.family ? hit.family : id
}

export interface DashboardModel {
  name: string
  amount: number
}

export interface DashboardPoint {
  day: number
  amount: number
}

export interface DashboardRequest {
  id: string
  time: string
  model: string
  input: number
  output: number
  cache: number
  cost: number
}

/** 概览页数据；金额单位一律为积分（1 积分 = ¥1） */
/** 按应用归因的用量分布（接口 groupBy=app） */
export interface DashboardSource {
  /** 原样回传给 usage/logs 的 sourceApp 值 */
  value: string
  /** 后端给的展示名，前端会优先用已知应用的本地名称 */
  label: string
  /** 近 30 天消耗（积分），用于排序 */
  cost: number
  /**
   * 近 30 天逐日消耗（积分），与 costSeries 同一时间轴、同样补齐 0。
   * 用于趋势图叠加对比：groupBy=app 的接口本来就返回逐日点，
   * 早先只把点求和成 cost 就丢掉了时间维度，导致「Claude 这周比上周多吗」答不了。
   */
  series?: number[]
}

export interface DashboardData {
  balance: number
  todayCost: number
  todayRequests: number
  todayTokens: number
  monthCost: number
  monthRequests: number
  monthDaysLeft: number
  totalCost: number
  /**
   * 累计 Token / 累计请求数。
   *
   * 平台目前没有累计口径的接口（`GET /consumer/usage` 的窗口上限 400 天），
   * 逐段拉窗口既不准确也太重，所以这里保持可选、由后端补 `/consumer/usage/total` 后再填。
   * 为 undefined 时界面显示「—」，**不允许**用 30 天或 400 天的窗口数据冒充累计值。
   */
  totalTokens?: number
  totalRequests?: number
  updatedAt: string
  models: DashboardModel[]
  costSeries: DashboardPoint[]
  costTotal: number
  /**
   * 有调用量的应用，按消耗排序。筛选项由它生成，而不是前端写死——
   * 平台加了新应用、或某个应用还没产生调用，界面都能自动对上。
   */
  sources?: DashboardSource[]
  requests: DashboardRequest[]
}

export interface DashboardResult {
  ok: boolean
  data?: DashboardData
  code?: string
  message?: string
}
