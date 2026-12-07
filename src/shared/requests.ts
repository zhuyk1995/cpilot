/**
 * 请求明细的跨进程类型。
 *
 * 为什么单独放 shared 而不是直接用 main/api/usage 的类型：
 * 渲染层不能 import 主进程模块（会打进 renderer bundle，且带 node 依赖）。
 * 这里只放「界面真正要用的字段」，接口多给的字段不外泄。
 */

export interface RequestLogItem {
  id: string
  /** ISO 时间串，界面自己按本地时区格式化 */
  time: string
  /** 原始模型 id；界面用 modelDisplayName 转可读名 */
  model: string
  input: number
  output: number
  cache: number
  /** 积分（1 积分 = ¥1） */
  cost: number
  /** 成功 / 失败，接口原值 */
  status: string
  /** 归因到哪个应用，可能为空 */
  sourceApp: string
}

export interface RequestLogPage {
  ok: boolean
  code?: string
  message?: string
  /** 符合条件的总条数，用于「还有多少条」 */
  total: number
  items: RequestLogItem[]
  /** 本次是否还有下一页：按 total 与 offset+items.length 推算 */
  hasMore: boolean
}

export interface RequestLogQuery {
  /** 归因应用；不传 = 全部 */
  sourceApp?: string
  /** 模型原始 id；不传 = 全部 */
  model?: string
  status?: 'success' | 'failure'
  /** 默认 20 */
  limit?: number
  offset?: number
  /** 回看天数，默认 30，最大 400（接口窗口上限） */
  days?: number
}
