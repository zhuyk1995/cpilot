import type { Account, AppInfo, CostPoint, ModelCost, OverviewData, Scope } from '../types'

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

const DAYS = [1.2, 0.8, 1.6, 0.6, 2.4, 1.1, 0.9, 1.4, 0.7, 1.9, 1.3, 0.9, 2.1, 1.0, 0.8, 1.5, 1.2, 0.7, 1.8, 1.1, 0.9, 1.6, 1.2, 0.8, 1.4, 1138.6, 0.9, 1.1, 0.7, 1.3, 0.8]

const DEVICE_DAYS = [0.4, 0.2, 0.5, 0.1, 0.7, 0.3, 0.2, 0.4, 0.2, 0.6, 0.3, 0.2, 0.7, 0.3, 0.2, 0.4, 0.3, 0.2, 0.5, 0.3, 0.2, 0.4, 0.3, 0.2, 0.4, 286.2, 0.2, 0.3, 0.2, 0.3, 0.2]

function toSeries(values: number[]): CostPoint[] {
  return values.map((amount, index) => ({ day: index + 1, amount }))
}

const ACCOUNT_MODELS: ModelCost[] = [
  { name: 'Claude Opus 5.5', amount: 751.61 },
  { name: 'Claude Sonnet 5.5', amount: 421.99 },
  { name: 'GPT-6.1 Sol', amount: 0.17 }
]

const DEVICE_MODELS: ModelCost[] = [
  { name: 'Claude Opus 5.5', amount: 186.42 },
  { name: 'Claude Sonnet 5.5', amount: 109.76 },
  { name: 'GPT-6.1 Sol', amount: 0.17 }
]

export function getMockOverview(scope: Scope, updatedAt = '16:12'): OverviewData {
  if (scope === 'device') {
    return {
      usage: {
        balance: 3826.12,
        todayCost: 18.42,
        todayRequests: 213,
        monthCost: 296.35,
        monthRequests: 3210,
        monthDaysLeft: 64,
        todayTokens: '6,180 万',
        totalCost: 296.35,
        totalTokens: '8.9 亿 Token',
        totalRequests: 3210,
        updatedAt
      },
      models: DEVICE_MODELS,
      costSeries: toSeries(DEVICE_DAYS),
      costTotal: 296.35
    }
  }

  return {
    usage: {
      balance: 3826.12,
      todayCost: 73.89,
      todayRequests: 866,
      monthCost: 1173.88,
      monthRequests: 11865,
      monthDaysLeft: 78,
      todayTokens: '2.41 亿',
      totalCost: 1173.88,
      totalTokens: '33.3 亿 Token',
      totalRequests: 11865,
      updatedAt
    },
    models: ACCOUNT_MODELS,
    costSeries: toSeries(DAYS),
    costTotal: 1173.88
  }
}